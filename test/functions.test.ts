import { InngestTestEngine, mockCtx } from "@inngest/test";
import { RetryAfterError } from "inngest";
import { describe, expect, test, vi } from "vitest";
import { DeliveryStore } from "../src/deliveries.js";
import { FakeEmailSender } from "../src/fakeEmail.js";
import { backoffMs, createPipeline } from "../src/functions.js";

const config = { slaSeconds: 20, backoffBaseMs: 2000, sendConcurrency: 3 };

function setup(sender = new FakeEmailSender()) {
  const store = new DeliveryStore();
  return { store, sender, ...createPipeline({ store, sender, config }) };
}

const request = (over: Partial<Record<string, unknown>> = {}) => ({
  name: "notification/requested",
  data: {
    notificationId: "mat-1:l-ana",
    learnerId: "l-ana",
    email: "ana@example.test",
    courseId: "course-101",
    materialId: "mat-1",
    title: "Week 3 slides",
    requestedAt: 1_000,
    ...over,
  },
});

describe("fan-out", () => {
  test("requests one notification per opted-in learner, keyed by material and learner", async () => {
    const { fanOut } = setup();
    const t = new InngestTestEngine({ function: fanOut });
    const { result, ctx } = await t.execute({
      events: [{ name: "course/material.uploaded", data: { courseId: "course-101", materialId: "mat-1", title: "Week 3" } }],
      steps: [{ id: "request-notifications", handler: () => ({ ids: [] }) }],
    });

    expect(result).toEqual({ requested: 5 });
    const [, events] = (ctx.step.sendEvent as any).mock.calls[0];
    expect(events.map((e: any) => e.id)).toEqual([
      "mat-1:l-ana",
      "mat-1:l-ben",
      "mat-1:l-dev",
      "mat-1:l-eli",
      "mat-1:l-fay",
    ]);
    // l-chen opted out of upload notifications
    expect(events.some((e: any) => e.data.learnerId === "l-chen")).toBe(false);
  });

  test("sends nothing for a course with no learners", async () => {
    const { fanOut } = setup();
    const t = new InngestTestEngine({ function: fanOut });
    const { result, ctx } = await t.execute({
      events: [{ name: "course/material.uploaded", data: { courseId: "nope", materialId: "m", title: "t" } }],
    });
    expect(result).toEqual({ requested: 0 });
    expect(ctx.step.sendEvent).not.toHaveBeenCalled();
  });
});

describe("send-notification", () => {
  test("records delivery and emits notification/delivered", async () => {
    const { sendNotification, store } = setup();
    const t = new InngestTestEngine({ function: sendNotification });
    const { result, ctx } = await t.execute({
      events: [request()],
      steps: [{ id: "emit-delivered", handler: () => ({ ids: [] }) }],
    });

    expect(result).toMatchObject({ tries: 1 });
    expect(store.get("mat-1:l-ana")).toMatchObject({ status: "delivered" });
    expect(ctx.step.sendEvent).toHaveBeenCalledWith(
      "emit-delivered",
      expect.objectContaining({
        name: "notification/delivered",
        data: expect.objectContaining({ notificationId: "mat-1:l-ana", attempts: 1 }),
      }),
    );
  });

  test("a provider error becomes a RetryAfterError with the first backoff", async () => {
    const { sendNotification, store } = setup(new FakeEmailSender({ failFirst: { "ana@example.test": 1 } }));
    const t = new InngestTestEngine({ function: sendNotification });
    const { error } = (await t.execute({ events: [request()] })) as { error?: any };

    // @inngest/test does not model retries, so the run stops at the first failure.
    expect(error?.name).toBe("RetryAfterError");
    expect(store.get("mat-1:l-ana")?.attempts).toHaveLength(1);
    expect(store.get("mat-1:l-ana")?.status).toBe("pending");
  });

  test("backoff doubles each retry", () => {
    expect([0, 1, 2, 3].map((n) => backoffMs(n, 2000))).toEqual([2000, 4000, 8000, 16000]);
    // RetryAfterError sends whole seconds to Inngest.
    expect(new RetryAfterError("x", backoffMs(2, 2000)).retryAfter).toBe("8");
  });
});

// Mocking the wait-for-delivery step through `steps` hits a known bug
// (inngest-js #1652, see ISSUES.md), so these tests swap in a fake
// step.waitForEvent with the documented transformCtx hook instead.
function slaEngine(fn: ConstructorParameters<typeof InngestTestEngine>[0]["function"], waitResult: unknown) {
  const waitForEvent = vi.fn(async () => waitResult);
  const t = new InngestTestEngine({
    function: fn,
    transformCtx: (ctx) => {
      const mocked = mockCtx(ctx);
      return { ...mocked, step: { ...mocked.step, waitForEvent } } as typeof ctx;
    },
  });
  return { t, waitForEvent };
}

describe("track-delivery-sla", () => {
  test("records a breach when no delivered event arrives before the timeout", async () => {
    const { trackSla, store } = setup();
    const { t, waitForEvent } = slaEngine(trackSla, null);
    const { result } = await t.execute({ events: [request()] });

    expect(result).toEqual({ sla: "breached" });
    expect(store.get("mat-1:l-ana")?.sla).toBe("breached");
    expect(waitForEvent).toHaveBeenCalledWith(
      "wait-for-delivery",
      expect.objectContaining({ timeout: "20s", match: "data.notificationId" }),
    );
  });

  test("records the SLA as met with delivery latency", async () => {
    const { trackSla, store } = setup();
    const { t } = slaEngine(trackSla, {
      name: "notification/delivered",
      data: { notificationId: "mat-1:l-ana", deliveredAt: 7_500, attempts: 3 },
    });
    const { result } = await t.execute({ events: [request()] });

    expect(result).toEqual({ sla: "met", latencyMs: 6_500 });
    expect(store.get("mat-1:l-ana")?.sla).toBe("met");
  });
});
