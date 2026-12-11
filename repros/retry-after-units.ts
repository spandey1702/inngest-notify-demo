// Repro: RetryAfterError.retryAfter is documented as milliseconds, but holds seconds.
// npx tsx repros/retry-after-units.ts   (no dev server needed)
import { RetryAfterError } from "inngest";

const err = new RetryAfterError("slow down", 2000); // 2000 ms
console.log(JSON.stringify(err.retryAfter)); // prints "2", not 2000 or "2000"
