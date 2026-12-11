// Sends one "course material uploaded" event to the local dev server, then
// polls the app's delivery log until every notification is settled.
//
//   npm run demo -- retry    course-101: ana fails twice then succeeds
//   npm run demo -- breach   course-202: bounce@ never delivers, SLA breach fires

import { inngest, materialUploaded } from "../src/client.js";
import type { Delivery } from "../src/deliveries.js";

const scenario = process.argv[2] ?? "retry";
const courseId = scenario === "breach" ? "course-202" : "course-101";
const materialId = `mat-${scenario}-${Date.now()}`;
const appUrl = process.env.APP_URL ?? "http://localhost:3000";
const timeoutMs = Number(process.env.DEMO_TIMEOUT_MS ?? 120_000);

const settled = (d: Delivery) => d.sla !== "waiting" && d.status !== "pending";

async function main() {
  const t0 = Date.now();
  const { ids } = await inngest.send(
    materialUploaded.create({ courseId, materialId, title: "Week 3 slides" }),
  );
  console.log(`sent course/material.uploaded for ${courseId}/${materialId} (event ${ids[0]})`);

  let mine: Delivery[] = [];
  let maxConcurrentSends = 0;
  while (Date.now() - t0 < timeoutMs) {
    await new Promise((r) => setTimeout(r, 1000));
    const body = (await (await fetch(`${appUrl}/deliveries`)).json()) as {
      maxConcurrentSends: number;
      deliveries: Delivery[];
    };
    maxConcurrentSends = body.maxConcurrentSends;
    mine = body.deliveries.filter((d) => d.notificationId.startsWith(`${materialId}:`));
    if (mine.length > 0 && mine.every(settled)) break;
  }

  console.log(`\nnotification                    tries  status     sla       latency  attempt gaps (ms)`);
  for (const d of mine.sort((a, b) => a.learnerId.localeCompare(b.learnerId))) {
    const gaps = d.attempts.slice(1).map((a, i) => a.at - d.attempts[i].at);
    const latency = d.deliveredAt ? `${d.deliveredAt - d.requestedAt}ms` : "-";
    console.log(
      `${d.learnerId.padEnd(8)} ${d.email.padEnd(22)} ${String(d.attempts.length).padStart(3)}  ` +
        `${d.status.padEnd(10)} ${d.sla.padEnd(9)} ${latency.padStart(8)}  ${gaps.join(", ") || "-"}`,
    );
    for (const a of d.attempts.filter((a) => !a.ok)) {
      console.log(`         failed try (inngest attempt ${a.inngestAttempt}): ${a.error}`);
    }
  }
  console.log(`\nmax concurrent sends seen by the fake provider so far: ${maxConcurrentSends}`);
  console.log(`settled: ${mine.length > 0 && mine.every(settled)} after ${Date.now() - t0}ms`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
