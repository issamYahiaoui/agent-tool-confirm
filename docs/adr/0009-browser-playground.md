# 0009. A playground that runs the package in the browser

Status: accepted · 2026-12-03 · shims replaced by the `web` entry point on 2026-12-04 ([ADR 0011](0011-web-crypto-keys.md))

## Context

Reading the threat model is slower than watching a token get refused. People should be able to
sign a call, approve it, and try to get around it, in a browser, without cloning anything,
signing up or handing over a key. Whatever they see must come from the package itself, not from
a rewrite that could drift from it.

The TypeScript core imports `createHmac`, `timingSafeEqual` and `randomBytes` from `node:crypto`
and uses a handful of `Buffer` encodings. Browsers have neither. Replay detection needs state
that outlives a single request, which a stateless Worker endpoint would not keep reliably.

## Decision

- The playground is a static page on the existing Cloudflare site, at `/playground/`. It needs no
  Worker script and no new resource.
- esbuild bundles the package from its source with two shims swapped in at build time: a
  `node:crypto` with HMAC-SHA256 from `@noble/hashes` and randomness from `crypto.getRandomValues`,
  and a `Buffer` with only the `ascii`, `utf8`, `hex` and `base64url` conversions the core calls.
  Everything else (canonical JSON, the token format, validation, expiry, the error codes, the
  in-memory spent-token store) is the package's own code.
- Ed25519 is not shimmed; its functions throw a readable error in the browser build. HMAC is
  enough to show every refusal, and a second curve implementation would be code to trust for no
  gain in the demo.
- All state lives in the page: a throwaway key from `crypto.getRandomValues`, the in-memory
  store, and a clock offset the visitor moves forward to show expiry (the public `now` option).
  The tools are simulated, and the page says so.
- The page makes no network requests. The site serves it with `connect-src 'none'` in its
  content security policy, so nothing typed can leave the browser, and there is nothing to log,
  rate-limit or store.
- CI runs the shared cross-language vectors through the browser bundle, unit-tests the
  playground session, and drives the page in Chromium at desktop and phone sizes. After each
  deploy the same Playwright suite runs against the live URL.

## Consequences

- The bundle is about 470 KB minified (100 KB gzipped), mostly Zod, which the core uses for
  validation. That loads in well under the ten-second target; trimming Zod locales would need
  changes to the core and is not worth it yet.
- If the core starts using another Node API, the browser build fails to bundle or the vector
  test fails, rather than the playground drifting quietly.
- A Web Crypto signer in the package would remove the `node:crypto` shim; the playground would
  then switch to it.

## Update, 2026-12-04

The package now has a `web` entry point whose keys use Web Crypto and whose core needs no
`Buffer` ([ADR 0011](0011-web-crypto-keys.md)). The playground bundles that entry point with no
shims and signs with `WebCryptoHmacKey`; `@noble/hashes` is gone. Ed25519 works in the browser
build too, and the bundle test now runs every vector, Ed25519 included.
