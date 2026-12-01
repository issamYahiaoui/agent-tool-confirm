import { Module, type DynamicModule } from '@nestjs/common';
import { Countersign } from '../application/countersign.ts';
import { CountersignGuard } from './countersign.guard.ts';
import { COUNTERSIGN_OPTIONS } from './tokens.ts';

export interface CountersignModuleOptions {
  readonly countersign: Countersign;
  /** Header carrying the token. Default `x-countersign-token`. */
  readonly header?: string;
}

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
