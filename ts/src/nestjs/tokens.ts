/** Injection token for the module options. */
export const COUNTERSIGN_OPTIONS = Symbol('countersign:options');
/** Injection token for the module's `purge` option. */
export const COUNTERSIGN_PURGE = Symbol('countersign:purge');
/** Metadata key set by `@Countersigned()`. */
export const COUNTERSIGNED = 'countersign:route';
/** Request property holding the verified call. */
export const VERIFIED_CALL = Symbol('countersign:verified-call');

export interface CountersignedOptions {
  /** Refuse tokens minted for any other tool. Strongly recommended. */
  readonly tool?: string;
  /** `confirm` executes; `reject` only spends the token. Default `confirm`. */
  readonly action?: 'confirm' | 'reject';
}
