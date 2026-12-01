import type { Algorithm } from '../domain/token.ts';

/** Produces signatures for new tokens. */
export interface Signer {
  readonly kid: string;
  readonly alg: Algorithm;
  sign(data: Uint8Array): Uint8Array;
}

/** Checks signatures on incoming tokens. One verifier per key id. */
export interface Verifier {
  readonly kid: string;
  readonly alg: Algorithm;
  verify(data: Uint8Array, signature: Uint8Array): boolean;
}
