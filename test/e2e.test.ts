// End to end against the real dev server. Needs `npm run inngest` and `npm start`
// running, then: npm run test:e2e
// Skipped in plain `npm test`.
import { describe, expect, test } from "vitest";
import { inngest, materialUploaded } from "../src/client.js";
import type { Delivery } from "../src/deliveries.js";

const appUrl = process.env.APP_URL ?? "http://localhost:3000";

async function runUpload(courseId: string, timeoutMs: number): Promise<Delivery[]> {
  const materialId = `e2e-${courseId}-${Date.now()}`;
  await inngest.send(materialUploaded.create({ courseId, materialId, title: "e2e" }));
  const t0 = Date.now();
  let mine: Delivery[] = [];
  while (Date.now() - t0 < timeoutMs) {
    await new Promise((r) => setTimeout(r, 1000));
    const body = (await (await fetch(`${appUrl}/deliveries`)).json()) as { deliveries: Delivery[] };
    mine = body.deliveries.filter((d) => d.notificationId.startsWith(`${materialId}:`));
    if (mine.length && mine.every((d) => d.sla !== "waiting" && d.status !== "pending")) break;
  }
  return mine;
}

const byLearner = (ds: Delivery[], id: string) => ds.find((d) => d.learnerId === id);

describe.skipIf(!process.env.RUN_E2E)("against the Inngest dev server", () => {
  test("a send that fails twice is retried and delivered within the SLA", async () => {
    const ds = await runUpload("course-101", 60_000);
    expect(ds.map((d) => d.learnerId).sort()).toEqual(["l-ana", "l-ben", "l-dev", "l-eli", "l-fay"]);

    const ana = byLearner(ds, "l-ana")!;
    expect(ana.attempts.map((a) => a.ok)).toEqual([false, false, true]);
    expect(ana.attempts.map((a) => a.inngestAttempt)).toEqual([0, 1, 2]);
    expect(ana.status).toBe("delivered");
    expect(ana.sla).toBe("met");
    // Backoff: second gap is about twice the first (2s then 4s requested).
    const [g1, g2] = [ana.attempts[1].at - ana.attempts[0].at, ana.attempts[2].at - ana.attempts[1].at];
    expect(g1).toBeGreaterThan(1000);
    expect(g2).toBeGreaterThan(g1 * 1.5);
  }, 70_000);

  test("a notification that never delivers fires the SLA breach and then fails", async () => {
    const ds = await runUpload("course-202", 60_000);
    const hal = byLearner(ds, "l-hal")!;
    expect(hal.sla).toBe("breached");
    expect(hal.status).toBe("failed");
    expect(hal.attempts).toHaveLength(5); // 1 try + 4 retries
    expect(hal.slaCheckedAt! - hal.requestedAt).toBeGreaterThanOrEqual(20_000);
    expect(byLearner(ds, "l-gus")?.status).toBe("delivered");
  }, 70_000);
});
