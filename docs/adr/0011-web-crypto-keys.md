# 0011. Web Crypto keys and an async signing path

Status: accepted · 2026-12-04

## Context

The TypeScript package signed with `node:crypto` and read and wrote token segments with Node's
`Buffer`. Neither exists in a browser, and on Cloudflare Workers only behind the Node.js
compatibility flag, so a page that verifies a token, or a Worker without that flag, could not use
the package. The playground worked around it with two shims at bundle time.

Web Crypto (`crypto.subtle`) is available in all of those runtimes and in Node 22, with HMAC-SHA256
and Ed25519. It is asynchronous: every `sign`, `verify` and `importKey` returns a promise. The
existing `preview` and `inspect` are synchronous and are used that way by callers today.

## Decision

- The core (domain, application, in-memory store) uses only what every runtime has: base64url
  and UTF-8 through `btoa`, `atob`, `TextEncoder` and `TextDecoder`, and token ids from
  `crypto.getRandomValues`. Encoding is unchanged byte for byte; the shared vectors prove it.
- Two new ports, `AsyncSigner` and `AsyncVerifier`, sit beside `Signer` and `Verifier`.
  `WebCryptoHmacKey`, `WebCryptoEd25519Signer` and `WebCryptoEd25519Verifier` implement them.
  Keys are imported lazily on first use, so constructors stay synchronous and still reject a
  short secret or a wrong-sized key at once.
- `Countersign` takes either kind of key. `previewAsync` and `inspectAsync` work with both;
  `confirm` and `reject` were already async and now verify through `inspectAsync`. The sync
  `preview` and `inspect` keep their signatures and refuse an async key with a `TypeError` that
  names the async method, instead of returning a promise where a value was promised.
- A new entry point, `agent-tool-confirm/web`, exports everything except the `node:crypto` keys.
  The main entry exports the same plus those keys, so Node users can mix both during a rotation.
- Web Crypto cannot derive an Ed25519 public key from a private key directly. The signer imports
  the seed once as extractable to read the public key from its JWK export, and signs with a
  separate non-extractable handle. `publicKey()` is therefore async.
- HMAC verification uses `crypto.subtle.verify`, which compares in constant time, rather than a
  hand-written comparison.
- The MCP wrapper uses `previewAsync` and `inspectAsync`, so it accepts either kind of key.
- CI runs the shared vectors through the Web Crypto keys under Node, and inside `workerd`
  through Miniflare: the test bundles a Worker from the `web` entry point with esbuild's neutral
  platform, so any import of a Node module fails the build.

## Consequences

- Workers, Deno and browsers can sign and confirm with the same tokens as Node and Python. The
  playground lost its shims and `@noble/hashes`, and now runs Ed25519 vectors too.
- Two methods more on `Countersign`. Merging them into async-only `preview` and `inspect` would
  be simpler but would break every existing caller; that can wait for a major version.
- The in-memory store is per isolate on Workers. The docs say to use a shared store there; a
  store for Workers is separate work.
