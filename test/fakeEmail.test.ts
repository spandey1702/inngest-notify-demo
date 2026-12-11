import { describe, expect, test } from "vitest";
import { FakeEmailSender, TransientSendError } from "../src/fakeEmail.js";

describe("FakeEmailSender", () => {
  test("fails the planned number of times for an address, then succeeds", async () => {
    const s = new FakeEmailSender({ failFirst: { "ana@x.test": 2 } });
    await expect(s.send("n1", "ana@x.test", "hi")).rejects.toBeInstanceOf(TransientSendError);
    await expect(s.send("n1", "ana@x.test", "hi")).rejects.toBeInstanceOf(TransientSendError);
    await expect(s.send("n1", "ana@x.test", "hi")).resolves.toMatchObject({ attempt: 3 });
  });

  test("counts attempts per notification, not per address", async () => {
    const s = new FakeEmailSender({ failFirst: { "ana@x.test": 1 } });
    await expect(s.send("n1", "ana@x.test", "hi")).rejects.toThrow();
    await expect(s.send("n2", "ana@x.test", "hi")).rejects.toThrow();
    expect(s.attemptsFor("n1")).toBe(1);
    expect(s.attemptsFor("n2")).toBe(1);
  });

  test("bounce addresses never succeed", async () => {
    const s = new FakeEmailSender();
    for (let i = 0; i < 5; i++) {
      await expect(s.send("n1", "bounce@x.test", "hi")).rejects.toThrow(/rejected/);
    }
  });

  test("random failures follow failRate", async () => {
    const fails = new FakeEmailSender({ failRate: 0.5, random: () => 0.1 });
    await expect(fails.send("n1", "a@x.test", "hi")).rejects.toThrow(/random/);
    const passes = new FakeEmailSender({ failRate: 0.5, random: () => 0.9 });
    await expect(passes.send("n1", "a@x.test", "hi")).resolves.toMatchObject({ attempt: 1 });
  });

  test("tracks the most sends in flight at once", async () => {
    const s = new FakeEmailSender({ latencyMs: 20 });
    await Promise.all([1, 2, 3, 4].map((i) => s.send(`n${i}`, `${i}@x.test`, "hi")));
    expect(s.maxInFlight).toBe(4);
  });
});
