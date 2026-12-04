import type { Algorithm } from '../domain/token.ts';

/** Produces signatures for new tokens, synchronously (for example with `node:crypto`). */
export interface Signer {
  readonly kid: string;
  readonly alg: Algorithm;
  sign(data: Uint8Array): Uint8Array;
}

/** Checks signatures on incoming tokens, synchronously. One verifier per key id. */
export interface Verifier {
  readonly kid: string;
  readonly alg: Algorithm;
  verify(data: Uint8Array, signature: Uint8Array): boolean;
}

/** Produces signatures asynchronously, for example with Web Crypto (`crypto.subtle`). */
export interface AsyncSigner {
  readonly kid: string;
  readonly alg: Algorithm;
  sign(data: Uint8Array): Promise<Uint8Array>;
}

/** Checks signatures asynchronously, for example with Web Crypto (`crypto.subtle`). */
export interface AsyncVerifier {
  readonly kid: string;
  readonly alg: Algorithm;
  verify(data: Uint8Array, signature: Uint8Array): Promise<boolean>;
}

/** Any key that can sign: `Countersign.previewAsync` takes both kinds, `preview` the sync kind. */
export type AnySigner = Signer | AsyncSigner;

/** Any key that can verify: `inspectAsync`, `confirm` and `reject` take both kinds. */
export type AnyVerifier = Verifier | AsyncVerifier;
