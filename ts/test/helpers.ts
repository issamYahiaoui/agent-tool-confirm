import { Countersign, HmacKey, MemorySpentTokenStore, type CountersignOptions } from '../src/index.ts';

export const SECRET = 'c2lnbmF0dXJlLWtleS1mb3ItdGVzdHMtb25seS0wMDE'; // 32 bytes, base64url
export const OTHER_SECRET = 'YW5vdGhlci1rZXktdGhhdC1tdXN0LW5vdC12ZXJpZnk';

export class FakeClock {
  constructor(public seconds = 1_767_225_600) {}
  readonly now = (): number => this.seconds;
  advance(seconds: number): void {
    this.seconds += seconds;
  }
}

export function makeCountersign(overrides: Partial<CountersignOptions> = {}) {
  const clock = new FakeClock();
  const store = new MemorySpentTokenStore();
  const countersign = new Countersign({
    signer: new HmacKey({ kid: 'k1', secret: SECRET }),
    store,
    now: clock.now,
    ...overrides,
  });
  return { countersign, clock, store };
}

export const DELETE_CALL = { name: 'delete_customer', arguments: { customerId: 'cus_42', hard: true } };
