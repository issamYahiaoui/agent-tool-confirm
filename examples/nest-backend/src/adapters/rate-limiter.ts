/**
 * Sliding one-minute window shared by every caller of one process. The example has one card and no
 * users, so a per-process cap is what bounds what a running demo can spend.
 */
export class SlidingWindowRateLimiter {
  readonly #limit: number;
  readonly #windowMs: number;
  readonly #now: () => number;
  #calls: number[] = [];

  constructor(limit: number, { windowMs = 60_000, now = Date.now } = {}) {
    this.#limit = limit;
    this.#windowMs = windowMs;
    this.#now = now;
  }

  /** Counts a call and returns true, or returns false when the window is full. */
  tryAcquire(): boolean {
    const now = this.#now();
    this.#calls = this.#calls.filter((at) => now - at < this.#windowMs);
    if (this.#calls.length >= this.#limit) return false;
    this.#calls.push(now);
    return true;
  }
}
