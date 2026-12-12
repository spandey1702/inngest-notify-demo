import { RetryAfterError } from "inngest";
import {
  inngest,
  materialUploaded,
  notificationDelivered,
  notificationRequested,
} from "./client.js";
import { DeliveryStore } from "./deliveries.js";
import { FakeEmailSender, TransientSendError } from "./fakeEmail.js";
import { learnersToNotify } from "./learners.js";

export type PipelineConfig = {
  // How long a learner may wait for a notification before it counts as an SLA breach.
  slaSeconds: number;
  // Backoff before retry n (0-based) is backoffBaseMs * 2^n.
  backoffBaseMs: number;
  // Max sends in flight at once, across all notifications.
  sendConcurrency: number;
};

export const SEND_RETRIES = 4;

export const backoffMs = (attempt: number, baseMs: number) => baseMs * 2 ** attempt;

const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);

export function createPipeline(deps: {
  store: DeliveryStore;
  sender: FakeEmailSender;
  config: PipelineConfig;
}) {
  const { store, sender, config } = deps;

  // 1. Upload event -> one notification/requested event per opted-in learner.
  const fanOut = inngest.createFunction(
    { id: "fan-out-upload-notifications", triggers: [materialUploaded] },
    async ({ event, step }) => {
      const { courseId, materialId, title } = event.data;

      const plan = await step.run("load-learners", () => ({
        learners: learnersToNotify(courseId),
        requestedAt: Date.now(),
      }));

      if (plan.learners.length === 0) {
        return { requested: 0 };
      }

      await step.sendEvent(
        "request-notifications",
        plan.learners.map((l) => ({
          name: notificationRequested.name,
          // Inngest treats the event id as an idempotency key, so one id per
          // material and learner. Replays are not tested in this demo.
          id: `${materialId}:${l.id}`,
          data: {
            notificationId: `${materialId}:${l.id}`,
            learnerId: l.id,
            email: l.email,
            courseId,
            materialId,
            title,
            requestedAt: plan.requestedAt,
          },
        })),
      );

      return { requested: plan.learners.length };
    },
  );

  // 2. Send one notification, retrying with exponential backoff on provider errors.
  const sendNotification = inngest.createFunction(
    {
      id: "send-notification",
      triggers: [notificationRequested],
      retries: SEND_RETRIES,
      concurrency: { limit: config.sendConcurrency },
      onFailure: async ({ event, error }) => {
        const req = event.data.event.data;
        const d = store.ensure(req.notificationId, req.learnerId, req.email, req.requestedAt);
        d.status = "failed";
        log(`[send] ${req.notificationId} gave up after retries: ${error.message}`);
      },
    },
    async ({ event, step, attempt }) => {
      const req = event.data;

      const sent = await step.run("send-email", async () => {
        const d = store.ensure(req.notificationId, req.learnerId, req.email, req.requestedAt);
        try {
          const r = await sender.send(req.notificationId, req.email, `New material: ${req.title}`);
          const deliveredAt = Date.now();
          d.attempts.push({ at: deliveredAt, ok: true, inngestAttempt: attempt });
          d.status = "delivered";
          d.deliveredAt = deliveredAt;
          log(`[send] ${req.notificationId} delivered on try ${d.attempts.length}`);
          return { messageId: r.messageId, deliveredAt, tries: d.attempts.length };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          d.attempts.push({ at: Date.now(), ok: false, error: message, inngestAttempt: attempt });
          if (err instanceof TransientSendError) {
            const wait = backoffMs(attempt, config.backoffBaseMs);
            log(
              attempt < SEND_RETRIES
                ? `[send] ${req.notificationId} failed (${message}), retry in ${wait}ms`
                : `[send] ${req.notificationId} failed (${message}), no retries left`,
            );
            throw new RetryAfterError(message, wait);
          }
          throw err;
        }
      });

      await step.sendEvent("emit-delivered", {
        name: notificationDelivered.name,
        data: { notificationId: req.notificationId, deliveredAt: sent.deliveredAt, attempts: sent.tries },
      });

      return sent;
    },
  );

  // 3. Watch each notification against the SLA. No delivered event in time -> breach.
  const trackSla = inngest.createFunction(
    { id: "track-delivery-sla", triggers: [notificationRequested] },
    async ({ event, step }) => {
      const req = event.data;

      const delivered = await step.waitForEvent("wait-for-delivery", {
        event: notificationDelivered,
        timeout: `${config.slaSeconds}s`,
        match: "data.notificationId",
      });

      if (!delivered) {
        await step.run("record-sla-breach", () => {
          const d = store.ensure(req.notificationId, req.learnerId, req.email, req.requestedAt);
          d.sla = "breached";
          d.slaCheckedAt = Date.now();
          log(`[sla] BREACH ${req.notificationId}: not delivered within ${config.slaSeconds}s`);
        });
        return { sla: "breached" as const };
      }

      const latencyMs = delivered.data.deliveredAt - req.requestedAt;
      await step.run("record-sla-met", () => {
        const d = store.ensure(req.notificationId, req.learnerId, req.email, req.requestedAt);
        d.sla = "met";
        d.slaCheckedAt = Date.now();
        log(`[sla] met ${req.notificationId} in ${latencyMs}ms`);
      });
      return { sla: "met" as const, latencyMs };
    },
  );

  return { fanOut, sendNotification, trackSla, functions: [fanOut, sendNotification, trackSla] };
}
