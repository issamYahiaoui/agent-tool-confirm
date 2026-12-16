import 'reflect-metadata';
import { Module, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PURGE_INTERVAL_SECONDS, schedulePurge, type SpentTokenStore } from '../src/index.ts';
import { CountersignModule, CountersignPurger } from '../src/nestjs/index.ts';
import { DELETE_CALL, makeCountersign } from './helpers.ts';

/** One short-lived and one long-lived token, both spent: two rows in the store. */
async function spendShortAndLong() {
  const harness = makeCountersign();
  const short = harness.countersign.preview(DELETE_CALL, { ttlSeconds: 60 });
  const long = harness.countersign.preview(DELETE_CALL, { ttlSeconds: 3_600 });
  await harness.countersign.confirm(short.token);
  await harness.countersign.confirm(long.token);
  return harness;
}

describe('Countersign.purgeExpired', () => {
  it('removes expired rows by the instance clock and keeps live ones', async () => {
    const { countersign, clock, store } = await spendShortAndLong();
    expect(await countersign.purgeExpired()).toBe(0);
    clock.advance(61);
    expect(await countersign.purgeExpired()).toBe(1);
    expect(store.size).toBe(1);
  });

  it('keeps a row until the leeway has passed too', async () => {
    const { countersign, clock, store } = makeCountersign({ leewaySeconds: 30 });
    await countersign.confirm(countersign.preview(DELETE_CALL, { ttlSeconds: 60 }).token);
    clock.advance(61);
    expect(await countersign.purgeExpired()).toBe(0);
    clock.advance(30);
    expect(await countersign.purgeExpired()).toBe(1);
    expect(store.size).toBe(0);
  });
});

describe('schedulePurge', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('purges every interval: expired rows go, live rows stay', async () => {
    const { countersign, clock, store } = await spendShortAndLong();
    const purged: number[] = [];
    const schedule = schedulePurge(countersign, { everySeconds: 120, onPurged: (n) => purged.push(n) });

    await vi.advanceTimersByTimeAsync(120_000);
    expect(purged).toEqual([0]);
    expect(store.size).toBe(2);

    clock.advance(61);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(purged).toEqual([0, 1]);
    expect(store.size).toBe(1);

    schedule.stop();
    clock.advance(3_600);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(purged).toEqual([0, 1]);
    expect(store.size).toBe(1);
  });

  it('defaults to 300 seconds', async () => {
    const { countersign, clock, store } = await spendShortAndLong();
    clock.advance(61);
    const schedule = schedulePurge(countersign);
    expect(DEFAULT_PURGE_INTERVAL_SECONDS).toBe(300);
    await vi.advanceTimersByTimeAsync(299_000);
    expect(store.size).toBe(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(store.size).toBe(1);
    schedule.stop();
  });

  it('keeps running after a failed purge and reports the error', async () => {
    const errors: unknown[] = [];
    let calls = 0;
    const target = {
      purgeExpired: () => (++calls === 1 ? Promise.reject(new Error('db down')) : Promise.resolve(3)),
    };
    const purged: number[] = [];
    const schedule = schedulePurge(target, {
      everySeconds: 1,
      onError: (e) => errors.push(e),
      onPurged: (n) => purged.push(n),
    });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(errors).toHaveLength(1);
    expect(purged).toEqual([3]);
    schedule.stop();
  });

  it('skips a tick while the previous purge is still running', async () => {
    let started = 0;
    let finish: (n: number) => void = () => undefined;
    const target = {
      purgeExpired: () => {
        started += 1;
        return new Promise<number>((resolve) => (finish = resolve));
      },
    };
    const schedule = schedulePurge(target, { everySeconds: 1 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(started).toBe(1);
    finish(0);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(started).toBe(2);
    schedule.stop();
  });

  it('runs one purge on demand', async () => {
    const { countersign, clock, store } = await spendShortAndLong();
    const schedule = schedulePurge(countersign);
    clock.advance(3_601);
    expect(await schedule.runOnce()).toBe(2);
    expect(store.size).toBe(0);
    schedule.stop();
  });

  it('refuses an interval that is not a positive whole number of seconds', () => {
    const { countersign } = makeCountersign();
    expect(() => schedulePurge(countersign, { everySeconds: 0 })).toThrow();
    expect(() => schedulePurge(countersign, { everySeconds: 1.5 })).toThrow();
  });
});

describe('CountersignModule purge option', () => {
  let app: INestApplication | undefined;
  beforeEach(() => vi.useFakeTimers());
  afterEach(async () => {
    await app?.close();
    app = undefined;
    vi.useRealTimers();
  });

  async function boot(purge: boolean | { everySeconds: number } | undefined) {
    const harness = await spendShortAndLong();
    @Module({
      imports: [
        CountersignModule.forRoot({
          countersign: harness.countersign,
          ...(purge === undefined ? {} : { purge }),
        }),
      ],
    })
    class AppModule {}
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useLogger(false);
    await app.init();
    return { ...harness, app };
  }

  it('purges on its interval while the app runs and stops on shutdown', async () => {
    const { clock, store, app: running } = await boot({ everySeconds: 60 });
    clock.advance(61);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.size).toBe(1);

    await running.close();
    app = undefined;
    clock.advance(3_600);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(store.size).toBe(1);
  });

  it('uses the 300 second default with `purge: true`', async () => {
    const { clock, store } = await boot(true);
    clock.advance(61);
    await vi.advanceTimersByTimeAsync(299_000);
    expect(store.size).toBe(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(store.size).toBe(1);
  });

  it('does not purge unless asked, and still offers an on-demand purge', async () => {
    const { clock, store, app: running } = await boot(undefined);
    clock.advance(61);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(store.size).toBe(2);
    expect(await running.get(CountersignPurger).purgeNow()).toBe(1);
    expect(store.size).toBe(1);
  });

  it('logs a failed purge and keeps the app running', async () => {
    let attempts = 0;
    const failing: SpentTokenStore = {
      markSpent: () => Promise.resolve(true),
      purgeExpired: () => {
        attempts += 1;
        return Promise.reject(new Error('db down'));
      },
    };
    const { countersign } = makeCountersign({ store: failing });
    @Module({ imports: [CountersignModule.forRoot({ countersign, purge: { everySeconds: 1 } })] })
    class FailingModule {}
    const moduleRef = await Test.createTestingModule({ imports: [FailingModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useLogger(false);
    await app.init();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(attempts).toBe(3);
  });
});
