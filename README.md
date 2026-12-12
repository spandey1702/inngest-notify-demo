# inngest-notify-demo

When course material is uploaded, notify every enrolled learner who opted in,
retry failed sends with exponential backoff, and flag any notification that
isn't delivered within an SLA. Built on the Inngest TypeScript SDK (v4) and
run against the local Inngest dev server.

Modeled on the course material upload notification pipeline I built at Keelworks Foundation.

No real emails are sent and no keys are needed. The email provider is a fake
that fails on purpose.

## How it works

Three Inngest functions in `src/functions.ts`:

1. **fan-out-upload-notifications**, triggered by `course/material.uploaded`.
   It loads the course's learners in a `step.run`, skips anyone who opted out,
   and sends one `notification/requested` event per learner with
   `step.sendEvent`. The event id is set to `materialId:learnerId`, which
   Inngest treats as an idempotency key. Replays were not tested here.
2. **send-notification**, triggered by `notification/requested`. It sends the
   email inside `step.run`. On a provider error it throws a `RetryAfterError`
   with a 2s, 4s, 8s, 16s backoff (4 retries). Sends run with a
   concurrency limit of 3. When the send succeeds it emits
   `notification/delivered`. If all retries fail, `onFailure` marks the
   notification as failed.
3. **track-delivery-sla**, also triggered by `notification/requested`. It
   waits for the matching `notification/delivered` with `step.waitForEvent`
   (matched on `data.notificationId`), timing out at the SLA. A timeout
   records an SLA breach.

The fake sender (`src/fakeEmail.ts`) fails `ana@example.test` twice and then
succeeds, always fails `bounce@example.test`, and fails any other send at
random 20% of the time (`FAIL_RATE`). Delivery records are kept in memory and
served at `GET /deliveries`.

The SLA is 20 seconds (`SLA_SECONDS`). That number is made up for the demo,
not taken from the real pipeline. It's short so the breach path shows up quickly.

## Run it

Tested on Node 20.19.2. Use three terminals:

```sh
npm install
npm run inngest            # terminal 1: Inngest dev server, UI at http://localhost:8288
npm start                  # terminal 2: the app on :3000
npm run demo -- retry      # terminal 3, or: npm run demo -- breach
```

Tests: `npm test` (unit). With the dev server and app running,
`npm run test:e2e` runs the end-to-end tests.

## What it measured

From one run on 2026-12-11, dev server 1.53.0, using the default settings
above.

**Retry run** (`course-101`, 6 learners, 1 opted out):

| learner | tries | result | requested to delivered |
|---|---|---|---|
| ana | 3 (2 failed, then sent) | delivered, SLA met | 6001 ms |
| ben, dev, eli, fay | 1 | delivered, SLA met | 468 to 893 ms |
| chen | 0 | skipped, opted out | - |

- Gaps between ana's tries: 1568 ms, then 4003 ms (2s and 4s requested). The
  first retry came early. See ISSUES.md item 2.
- The fake provider never saw more than 3 sends in flight at once, matching
  the concurrency limit of 3.

**Breach run** (`course-202`):

| learner | tries | result |
|---|---|---|
| gus | 1 | delivered in 605 ms, SLA met |
| hal (bounce) | 5, all failed | SLA breach recorded 20,391 ms after the request; marked failed by `onFailure` after the 5th try at +30,506 ms |

The breach fired while retries were still in progress, before the send gave up.

**Tests**

- `npm test`: 12 passed (2 end-to-end tests skipped without the dev server).
- `npm run test:e2e`: 2 passed in 57.8 s against the running dev server. The
  tests check that ana took exactly 3 tries with Inngest attempts 0, 1, 2 and
  met the SLA, and that hal breached the SLA, made 5 tries and ended up failed.

## Problems found

See [ISSUES.md](ISSUES.md). There are 7 items, each with a repro in `repros/`.
Among them: the package README's `send()` example fails in v4, and the dev
server retries a `RetryAfterError` up to a second early.

## Layout

```
src/client.ts       Inngest client and event types
src/functions.ts    the three functions
src/fakeEmail.ts    flaky fake email provider
src/learners.ts     fake enrollments and notification preferences
src/deliveries.ts   in-memory delivery records
src/server.ts       Express app serving /api/inngest and /deliveries
scripts/demo.ts     sends an upload event and prints the outcome
test/               unit tests (@inngest/test, vitest) and end-to-end tests
repros/             minimal reproductions for ISSUES.md
```
