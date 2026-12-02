import { Module, type DynamicModule, type ExecutionContext } from '@nestjs/common';
import { Countersign } from '../application/countersign.ts';
import { CountersignGuard } from './countersign.guard.ts';
import { COUNTERSIGN_OPTIONS } from './tokens.ts';

export interface CountersignModuleOptions {
  readonly countersign: Countersign;
  /** Header carrying the token. Default `x-countersign-token`. */
  readonly header?: string;
  /**
   * Resolves the approver for a request, for example the authenticated user's id. The guard
   * passes it to `confirm` and `reject`, so a token bound at preview (`audience`) is refused
   * as `wrong_audience` for anyone else. Return `undefined` when there is no approver.
   */
  readonly audience?: AudienceResolver;
}

/** Reads the approver from the request; runs after authentication guards. */
export type AudienceResolver = (
  context: ExecutionContext,
) => string | undefined | Promise<string | undefined>;

/** Registers the guard and exposes the `Countersign` instance for injection. */
@Module({})
export class CountersignModule {
  static forRoot(options: CountersignModuleOptions): DynamicModule {
    return {
      module: CountersignModule,
      global: true,
      providers: [
        { provide: COUNTERSIGN_OPTIONS, useValue: options },
        { provide: Countersign, useValue: options.countersign },
        CountersignGuard,
      ],
      exports: [COUNTERSIGN_OPTIONS, Countersign, CountersignGuard],
    };
  }
}
