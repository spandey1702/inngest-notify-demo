// Repro: how long after a RetryAfterError response does the dev server retry?
// Start the dev server (npm run inngest), then: npx tsx repros/retry-after-timing.ts
import express from "express";
import { Inngest, RetryAfterError } from "inngest";
import { serve } from "inngest/express";

const WORK_MS = Number(process.env.WORK_MS ?? 1500);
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
      await new Promise((r) => setTimeout(r, WORK_MS));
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
  await new Promise((r) => setTimeout(r, RETRY_AFTER_MS + WORK_MS * 2 + 4000));
  console.log(`step works for ${WORK_MS}ms, then throws RetryAfterError(.., ${RETRY_AFTER_MS}) -> header "retry-after: ${Math.ceil(RETRY_AFTER_MS / 1000)}"`);
  for (const k of keys) {
    const [first, second] = seen[k] ?? [];
    if (!first?.end || !second) { console.log(`${k}: retry not seen`); continue; }
    console.log(
      `${k}: error response -> retry start = ${second.start - first.end}ms, ` +
        `first request start -> retry start = ${second.start - first.start}ms`,
    );
  }
  server.close();
});
