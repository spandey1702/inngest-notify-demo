import express from "express";
import { serve } from "inngest/express";
import { inngest } from "./client.js";
import { DeliveryStore } from "./deliveries.js";
import { FakeEmailSender } from "./fakeEmail.js";
import { createPipeline } from "./functions.js";

const num = (v: string | undefined, d: number) => (v === undefined ? d : Number(v));

const store = new DeliveryStore();
const sender = new FakeEmailSender({
  // ana's first two sends fail, then succeed. Others fail at random FAIL_RATE.
  failFirst: { "ana@example.test": 2 },
  failRate: num(process.env.FAIL_RATE, 0.2),
  latencyMs: 300,
});
const config = {
  slaSeconds: num(process.env.SLA_SECONDS, 20),
  backoffBaseMs: num(process.env.BACKOFF_BASE_MS, 2000),
  sendConcurrency: 3,
};
const { functions } = createPipeline({ store, sender, config });

const app = express();
app.use(express.json({ limit: "4mb" }));
app.use("/api/inngest", serve({ client: inngest, functions }));
app.get("/deliveries", (_req, res) => {
  res.json({ config, maxConcurrentSends: sender.maxInFlight, deliveries: store.all() });
});

const port = num(process.env.PORT, 3000);
app.listen(port, () => {
  console.log(`app on http://localhost:${port}, serving Inngest at /api/inngest`);
  console.log(`config ${JSON.stringify(config)}`);
});
