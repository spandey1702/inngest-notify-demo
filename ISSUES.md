# Problems hit while building this

Things that were broken, confusing or badly documented in the Inngest SDK,
docs or dev server, found while building this demo on 2026-12-11. Only what
actually happened is listed. Each item has a repro in `repros/`.

Versions: `inngest` 4.27.0, `@inngest/test` 1.0.0, `inngest-cli` (dev server)
1.53.0, Node 20.19.2, TypeScript 7.0.2, macOS.

Repros that need the dev server expect `npm run inngest` running first.

## 1. The package README's `send` example does not work in v4

`node_modules/inngest/README.md` (and `packages/inngest/README.md` on `main`),
section "Sending events to trigger functions", shows:

```ts
inngest.send("app/user.signup", {
  data: { email: "text@example.com", user_id: "12345" },
});
```

In v4 `send` takes a single payload object. The example fails both ways:

- TypeScript: `error TS2345: Argument of type 'string' is not assignable to parameter of type 'SendEventPayload'.`
- Runtime (dev server): `Error: Inngest API Error: 406 event name is empty`

Repro: `npx tsx repros/readme-send.ts`. Delete its `@ts-ignore` line to see the type error.

Working form: `inngest.send({ name: "app/user.signup", data: { ... } })`.

I found no existing issue or PR for this, so I fixed it in inngest/inngest-js#1937.

## 2. Dev server retries a `RetryAfterError` up to 1 second early

`new RetryAfterError(msg, 2000)` sends `retry-after: 2`. The dev server starts
the retry at the start of the whole second at or before "error time + 2s", so
the real wait is anywhere from about 1.1s to 2s depending on when in the second
the step threw.

Repro: `THROW_AT_MS=900 npx tsx repros/retry-after-timing.ts`. Real output:

| step threw at | retry gap for `retry-after: 2` (5 runs) |
|---|---|
| .050s | 1926 to 1965 ms |
| .500s | 1476 to 1508 ms |
| .900s | 1113 to 1142 ms |

The demo app shows the same thing: every retry starts at about `.31`s (a whole
second plus the 300ms fake send). For example, ana's first send failed at
`23:52:02.745`, and the retry failed again at `23:52:04.313`.

Only tested on the dev server, not Inngest Cloud. I found no existing report.

## 3. `RetryAfterError.retryAfter` is documented as milliseconds but holds seconds

The doc comment on the field in `RetryAfterError.d.ts` says it "Represents
either a number of milliseconds or a RFC3339 date." The constructor stores
`Math.ceil(ms / 1000)` as a string, so `new RetryAfterError("x", 2000).retryAfter`
is `"2"`.

Repro: `npx tsx repros/retry-after-units.ts` prints `"2"`.

Small, but code that reads `err.retryAfter` for logging or metrics gets
the wrong unit.

## 4. Mocking `step.waitForEvent` in `@inngest/test` throws (already reported)

Mocking a `waitForEvent` step through the documented `steps` option fails with
`EventValidationError: Event not found in triggers: undefined`, whether the
mock returns `null` (timeout) or a matching event, and with `eventType()` or a
plain string event.

Repro: `npx vitest run -c repros/wait-for-event-mock/vitest.config.ts`. All 4
cases fail.

Cause, from reading `components/execution/engine.js`: the test engine passes
step data as a Promise. The engine awaits it, but the `waitForEvent` validation
branch then validates the raw Promise, which has no `name`.

Already reported as inngest/inngest-js#1652, with a fix open in #1669, not in
4.27.0. The SLA tests here work around it with the documented `transformCtx`
hook (see `test/functions.test.ts`).

## 5. Every planned retry prints a full error stack

Each `RetryAfterError` thrown on purpose to schedule a retry is logged by the
SDK as `Inngest step error` with a full stack trace. The demo's two runs
produced 8 of these for 8 planned retries, which makes real errors harder to
spot. I did not look for a way to quiet it.

Repro: any run of `repros/retry-after-timing.ts` prints one stack per retry.

## 6. Stack traces point at files that do not exist

With source maps on (tsx turns them on), SDK frames show paths like
`node_modules/src/components/Inngest.ts:632`. That folder does not exist. The
maps in `node_modules/inngest/components/execution/engine.js.map` list
`../../../src/...`, which resolves one level above the package, and the `src`
folder is not published anyway.

Repro: `npx tsx repros/readme-send.ts` and look at the stack.

## 7. `@inngest/test` README has an unfinished sentence

In "Running tests", after the first example, there is a line that just says
`An error` and stops.

## Documented limits that shaped the tests (not bugs)

- `@inngest/test` does not model retries; its README says so. A step that
  fails once ends the run, so the retry path is tested end to end against the
  dev server in `test/e2e.test.ts`.
- `@inngest/test` does not run `onFailure` handlers. The failed-delivery path
  is also covered only by the end-to-end test.
