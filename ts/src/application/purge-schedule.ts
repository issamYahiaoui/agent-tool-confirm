import { z } from 'zod';

/** Default interval between purges: the default token lifetime, so the store holds about two TTLs of rows. */
export const DEFAULT_PURGE_INTERVAL_SECONDS = 300;

const everySecondsSchema = z.number().int().min(1).max(86_400);

/** Anything that can purge, such as a `Countersign` instance. */
export interface Purgeable {
  purgeExpired(): Promise<number>;
}

export interface PurgeScheduleOptions {
  /** Seconds between purges. Default 300, at least 1, at most one day. */
  readonly everySeconds?: number;
  /** Called with the number of removed records after each successful purge. */
  readonly onPurged?: (removed: number) => void;
  /** Called when a purge fails. The schedule keeps running; the next tick tries again. */
  readonly onError?: (error: unknown) => void;
}

/** A running purge schedule. */
export interface PurgeSchedule {
  /** Runs one purge now, outside the interval. Resolves to the number of removed records. */
  runOnce(): Promise<number>;
  /** Stops the interval. A purge already in flight finishes on its own. */
  stop(): void;
}

/**
 * Calls `target.purgeExpired()` every `everySeconds`. A tick is skipped while the previous purge
 * is still running, so a slow database never piles up concurrent deletes. The timer does not keep
 * a Node process alive. Errors go to `onError` and never stop the schedule.
 */
export function schedulePurge(target: Purgeable, options: PurgeScheduleOptions = {}): PurgeSchedule {
  const everySeconds = everySecondsSchema.parse(options.everySeconds ?? DEFAULT_PURGE_INTERVAL_SECONDS);
  let running = false;

  const tick = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      const removed = await target.purgeExpired();
      options.onPurged?.(removed);
    } catch (error) {
      options.onError?.(error);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => void tick(), everySeconds * 1000);
  // Node returns a Timeout with `unref`; other runtimes return a number.
  (timer as { unref?: () => void }).unref?.();

  return {
    runOnce: () => target.purgeExpired(),
    stop: () => clearInterval(timer),
  };
}
