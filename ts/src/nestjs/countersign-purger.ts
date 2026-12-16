import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Countersign } from '../application/countersign.ts';
import { schedulePurge, type PurgeSchedule } from '../application/purge-schedule.ts';
import { COUNTERSIGN_PURGE } from './tokens.ts';

/** How the module purges spent-token records: `true` for the defaults, or an interval. */
export type CountersignPurgeOption = boolean | { readonly everySeconds?: number };

/**
 * Purges expired spent-token records on an interval while the application runs. Registered by
 * `CountersignModule.forRoot({ purge })`; starts on bootstrap and stops on shutdown.
 */
@Injectable()
export class CountersignPurger implements OnApplicationBootstrap, OnApplicationShutdown {
  readonly #logger = new Logger('Countersign');
  #schedule: PurgeSchedule | undefined;

  constructor(
    @Inject(Countersign) private readonly countersign: Countersign,
    @Inject(COUNTERSIGN_PURGE) private readonly option: CountersignPurgeOption,
  ) {}

  onApplicationBootstrap(): void {
    if (this.option === false || this.#schedule) return;
    const everySeconds = this.option === true ? undefined : this.option.everySeconds;
    this.#schedule = schedulePurge(this.countersign, {
      ...(everySeconds === undefined ? {} : { everySeconds }),
      onError: (error) => this.#logger.error(`purging spent tokens failed: ${String(error)}`),
    });
  }

  onApplicationShutdown(): void {
    this.#schedule?.stop();
    this.#schedule = undefined;
  }

  /** Purges now, outside the interval. Resolves to the number of removed records. */
  purgeNow(): Promise<number> {
    return this.countersign.purgeExpired();
  }
}
