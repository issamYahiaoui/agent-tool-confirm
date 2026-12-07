# 0012. Key rings from configuration

Status: accepted · 2026-12-07

## Context

`Countersign` already accepts a signing key plus extra `verifiers`, which is what a rotation
needs: sign with the new key, keep accepting tokens signed with the old one until they expire.
But every application had to read its secrets, build the right key class for each, and keep the
two lists in sync by hand. Getting it wrong fails quietly (the old key is dropped too early and
pending approvals stop working) or loudly in production (a typo in a secret).

## Decision

- One JSON format for both languages: an array of keys, each
  `{ "kid", "alg": "HS256", "secret" }` or `{ "kid", "alg": "EdDSA", "seed" | "publicKey" }`,
  with key material as unpadded base64url and an `active` flag. Exactly one key is active and it
  must be able to sign (an HMAC secret or an Ed25519 seed); key ids are unique. Field names are
  the same in TypeScript and Python, so one secret can be shared by services in both.
- Loaders read it from `COUNTERSIGN_KEYS` by default: `keyRingFromEnv()` in Node,
  `webKeyRingFromEnv(env)` for a Worker's `env` object, `KeyRing.from_env()` in Python. Each
  returns `{ signer, verifiers }`, which go straight into `Countersign`, so the core is unchanged.
- Validation is Zod in TypeScript and Pydantic in Python, in strict mode with unknown fields
  refused. Then each key is built by its existing class, so the rules on key sizes stay in one
  place; a failure there is reported with the key id.
- Error messages never contain key material. The JSON parsers' own messages can quote the
  input, so they are replaced; Pydantic errors are rendered without their input values. Tests
  check this for each kind of failure.
- No `pydantic-settings` dependency: the loader reads one variable, and a settings class would
  add a runtime dependency to every install for that. Applications that use
  `pydantic-settings` can pass the variable's value to `KeyRing.from_json`.

## Consequences

- A rotation is a configuration change in three deploys: add the new key as active and keep the
  old one; wait at least the token TTL; remove the old key.
- The ring is read once, when the application builds its `Countersign`. Changing it means a
  restart or a new instance, which is what the deploys above do anyway.
- Ed25519 entries in Python need the `ed25519` extra; it is imported only when a ring uses one.
