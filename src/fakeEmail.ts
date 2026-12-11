// A fake email provider. It never sends anything. It fails on purpose so the
// retry path runs:
//   - addresses in `failFirst` fail that many times, then succeed
//   - addresses starting with "bounce@" fail every time
//   - every other send fails at random with probability `failRate`

export class TransientSendError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TransientSendError";
  }
}

export type SendResult = { messageId: string; attempt: number };

export type FakeEmailOptions = {
  failFirst?: Record<string, number>;
  failRate?: number;
  latencyMs?: number;
  random?: () => number;
};

export class FakeEmailSender {
  private attempts = new Map<string, number>();
  private inFlight = 0;
  maxInFlight = 0;

  constructor(private opts: FakeEmailOptions = {}) {}

  attemptsFor(key: string): number {
    return this.attempts.get(key) ?? 0;
  }

  // `key` identifies one notification, so retries of the same notification
  // share a counter.
  async send(key: string, to: string, subject: string): Promise<SendResult> {
    const attempt = this.attemptsFor(key) + 1;
    this.attempts.set(key, attempt);

    this.inFlight++;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    try {
      if (this.opts.latencyMs) {
        await new Promise((r) => setTimeout(r, this.opts.latencyMs));
      }
      if (to.startsWith("bounce@")) {
        throw new TransientSendError(`provider rejected ${to} (attempt ${attempt})`);
      }
      const planned = this.opts.failFirst?.[to] ?? 0;
      if (attempt <= planned) {
        throw new TransientSendError(`provider timeout for ${to} (attempt ${attempt})`);
      }
      const rnd = this.opts.random ?? Math.random;
      if (planned === 0 && rnd() < (this.opts.failRate ?? 0)) {
        throw new TransientSendError(`random provider error for ${to} (attempt ${attempt})`);
      }
      void subject;
      return { messageId: `fake-${key}-${attempt}`, attempt };
    } finally {
      this.inFlight--;
    }
  }
}
