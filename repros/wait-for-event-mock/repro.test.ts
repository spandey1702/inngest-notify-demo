// Repro: mocking step.waitForEvent with @inngest/test@1.0.0 + inngest@4.27.0
// fails with "EventValidationError: Event not found in triggers: undefined",
// whether the mock returns null (timeout) or a matching event.
// Run: npx vitest run -c repros/wait-for-event-mock/vitest.config.ts
import { InngestTestEngine } from "@inngest/test";
import { Inngest, eventType } from "inngest";
import { expect, test } from "vitest";

const inngest = new Inngest({ id: "repro-wait-mock" });
const done = eventType("repro/done");

const withEventType = inngest.createFunction(
  { id: "wait-event-type", triggers: [{ event: "repro/start" }] },
  async ({ step }) => {
    const ev = await step.waitForEvent("wait", { event: done, timeout: "1m" });
    return ev ? "got event" : "timed out";
  },
);

const withString = inngest.createFunction(
  { id: "wait-string", triggers: [{ event: "repro/start" }] },
  async ({ step }) => {
    const ev = await step.waitForEvent("wait", { event: "repro/done", timeout: "1m" });
    return ev ? "got event" : "timed out";
  },
);

const cases = [
  ["eventType, mock returns null", withEventType, null, "timed out"],
  ["eventType, mock returns event", withEventType, { name: "repro/done", data: {} }, "got event"],
  ["string, mock returns null", withString, null, "timed out"],
  ["string, mock returns event", withString, { name: "repro/done", data: {} }, "got event"],
] as const;

for (const [name, fn, mocked, expected] of cases) {
  test(name, async () => {
    const t = new InngestTestEngine({ function: fn });
    const out = (await t.execute({
      events: [{ name: "repro/start", data: {} }],
      steps: [{ id: "wait", handler: () => mocked }],
    })) as { result?: unknown; error?: { message?: string } };
    expect(out.error?.message).toBeUndefined();
    expect(out.result).toBe(expected);
  });
}
