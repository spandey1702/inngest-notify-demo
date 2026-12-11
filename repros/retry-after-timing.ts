// Repro: how long after a RetryAfterError response does the dev server retry?
// Start the dev server (npm run inngest), then: npx tsx repros/retry-after-timing.ts
// THROW_AT_MS=900 makes the step throw at .900 of a wall-clock second (default 50).
// If the retry time is rounded down to the whole second, the retry arrives
// about THROW_AT_MS early.
import express from "express";
import { Inngest, RetryAfterError } from "inngest";
import { serve } from "inngest/express";

const THROW_AT_MS = Number(process.env.THROW_AT_MS ?? 50);
const RETRY_AFTER_MS = 2000;
const inngest = new Inngest({ id: "repro-retry-after", isDev: true });
const seen: Record<string, { start: number; end?: number }[]> = {};

const fn = inngest.createFunction(
  { id: "throws-retry-after", triggers: [{ event: "repro/retry-after" }], retries: 1 },
  async ({ event, step, attempt }) => {
    await step.run("work", async () => {
      const k = event.data.k as string;
      const rec = { start: Date.now() } as { start: number; end?: number };
      (seen[k] ??= []).push(rec);
      // Wait until the wall clock is at THROW_AT_MS within a second.
      const wait = (THROW_AT_MS - (Date.now() % 1000) + 1000) % 1000;
      await new Promise((r) => setTimeout(r, wait));
      rec.end = Date.now();
      if (attempt === 0) throw new RetryAfterError("try again later", RETRY_AFTER_MS);
      return "ok";
    });
  },
);

const app = express();
app.use(express.json());
app.use("/api/inngest", serve({ client: inngest, functions: [fn] }));
const server = app.listen(3100, async () => {
  await fetch("http://localhost:3100/api/inngest", { method: "PUT" }); // sync with dev server
  const keys = ["a", "b", "c", "d", "e"];
  for (const k of keys) await inngest.send({ name: "repro/retry-after", data: { k } });
  await new Promise((r) => setTimeout(r, RETRY_AFTER_MS + 6000));
  console.log(`step throws at .${String(THROW_AT_MS).padStart(3, "0")}s, RetryAfterError(.., ${RETRY_AFTER_MS}) -> header "retry-after: ${Math.ceil(RETRY_AFTER_MS / 1000)}"`);
  for (const k of keys) {
    const [first, second] = seen[k] ?? [];
    if (!first?.end || !second) { console.log(`${k}: retry not seen`); continue; }
    console.log(
      `${k}: threw at ${new Date(first.end).toISOString().slice(17, 23)}, retry started at ` +
        `${new Date(second.start).toISOString().slice(17, 23)}, gap ${second.start - first.end}ms`,
    );
  }
  server.close();
});
