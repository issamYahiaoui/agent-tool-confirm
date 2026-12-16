# Changelog

## [0.14.0](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.13.0...v0.14.0) (2026-12-16)

### Features

* **examples:** purge spent tokens in both example backends ([671e230](https://github.com/issamYahiaoui/agent-tool-confirm/commit/671e23076714797af4b7059d4b6a31cb8dceae32))
* **python:** purge expired spent tokens on a schedule, with a FastAPI lifespan ([a0c5d11](https://github.com/issamYahiaoui/agent-tool-confirm/commit/a0c5d11fa9407fc7a28b9a6c0578cced3329f8f6))
* **ts:** purge expired spent tokens on a schedule, with a NestJS provider ([a2ef7a8](https://github.com/issamYahiaoui/agent-tool-confirm/commit/a2ef7a81a8c3dd87fcda3b7f412a6c31f2b1414d))

## [0.13.0](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.12.0...v0.13.0) (2026-12-15)

### Features

* **site:** add an API reference for both packages at /api/ ([06edb17](https://github.com/issamYahiaoui/agent-tool-confirm/commit/06edb17975b53711e985579e5c98ef18e639d883))
* **ts:** export the types that public signatures use ([835d9e7](https://github.com/issamYahiaoui/agent-tool-confirm/commit/835d9e7ca71891a9457ed93bf55bb6a26f0b1c32))

### Bug Fixes

* **site:** keep the 88px section gap above a heading that follows a block ([5df83c7](https://github.com/issamYahiaoui/agent-tool-confirm/commit/5df83c7f871ed215d90174067fe6e8d9f2858ee1))

## [0.12.0](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.11.0...v0.12.0) (2026-12-14)

### Features

* **python:** ship an Alembic revision for the spent-token table ([5c09376](https://github.com/issamYahiaoui/agent-tool-confirm/commit/5c0937670d66e26b47b99351dd64d767dfa213e1))

### Bug Fixes

* **python:** declare the token id column as text, as the SQL migration does ([0bfa585](https://github.com/issamYahiaoui/agent-tool-confirm/commit/0bfa58573aca4bad562f4aa0c7b998d3e002eb91))

## [0.11.0](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.10.0...v0.11.0) (2026-12-11)

### Features

* **python:** add SyncCountersign with sync memory and SQL stores ([bcf4eeb](https://github.com/issamYahiaoui/agent-tool-confirm/commit/bcf4eeb6fede4cc019d079a3aee29735e21d1eed))

## [0.10.0](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.9.0...v0.10.0) (2026-12-10)

### Features

* **example:** let a model propose the calls in the FastAPI backend ([679165c](https://github.com/issamYahiaoui/agent-tool-confirm/commit/679165c30696608be94b02c0128ab93ead78bda4))
* **example:** let a model propose the calls in the NestJS backend ([61739f0](https://github.com/issamYahiaoui/agent-tool-confirm/commit/61739f00318cf6ec884db8a530cfb2c8f6d3244c))

## [0.9.0](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.8.0...v0.9.0) (2026-12-09)

### Features

* add a Redis spent-token store to the Python package ([4d37690](https://github.com/issamYahiaoui/agent-tool-confirm/commit/4d3769095be098ad3187e31d7f3fe4c9cc3c65bc))
* add a Redis spent-token store to the TypeScript package ([172014e](https://github.com/issamYahiaoui/agent-tool-confirm/commit/172014efbbe7695ec5b1671892d69ecce9699e26))

## [0.8.0](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.7.2...v0.8.0) (2026-12-07)

### Features

* **core:** load signing and verifying keys from a JSON key ring ([99e85bc](https://github.com/issamYahiaoui/agent-tool-confirm/commit/99e85bcb84a67f85802830088de3990638a488ee))
* **python:** load keys from a JSON key ring with KeyRing.from_env ([d7f491f](https://github.com/issamYahiaoui/agent-tool-confirm/commit/d7f491f755b89c1765c8d8591317682f5392646d))

## [0.7.2](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.7.1...v0.7.2) (2026-12-06)

### Bug Fixes

* take the shared stylesheet with the violet accent ([e30dafe](https://github.com/issamYahiaoui/agent-tool-confirm/commit/e30dafe93d7dbd8a053f12819cc9ac1e20cdc852))

## [0.7.1](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.7.0...v0.7.1) (2026-12-06)

### Bug Fixes

* **site:** check countersign.css for its own icon rule in the smoke test ([0004666](https://github.com/issamYahiaoui/agent-tool-confirm/commit/00046664a3efbea1a2a130508d2a58881a3507d8))

## [0.7.0](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.6.0...v0.7.0) (2026-12-04)

### Features

* **core:** sign with Web Crypto keys on Workers, Deno and browsers ([73da6e3](https://github.com/issamYahiaoui/agent-tool-confirm/commit/73da6e3face7f37a20d5a859a0f266fa8e360710))
* **mcp:** accept Web Crypto keys in the MCP wrapper ([4c687a8](https://github.com/issamYahiaoui/agent-tool-confirm/commit/4c687a8cd2b274f41c2d312870f742075abcdfd7))

### Bug Fixes

* **site:** take the current shared stylesheet with its chip border and select arrow ([1ec30fc](https://github.com/issamYahiaoui/agent-tool-confirm/commit/1ec30fc0885779e7e731157340f36401381e6435))

### Performance Improvements

* **core:** encode base64url from a table of character pairs ([2546310](https://github.com/issamYahiaoui/agent-tool-confirm/commit/25463107daa4c550c051b9c377f9a3c08ac1c152))
* **core:** use the runtime's own Buffer for base64url and UTF-8 when it has one ([04f6eab](https://github.com/issamYahiaoui/agent-tool-confirm/commit/04f6eabfd5eb6a6d3d48591a4c8017807f9f67f7))

## [0.6.0](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.5.1...v0.6.0) (2026-12-03)

### Features

* **example:** shared header with the icon theme switch and an arguments data table ([65186cd](https://github.com/issamYahiaoui/agent-tool-confirm/commit/65186cd9cdd52c3d8acaf0fc084645098870abd4))
* **playground:** show the payload as a JSON tree, the card in a block, an icon to clear the log ([42b3085](https://github.com/issamYahiaoui/agent-tool-confirm/commit/42b3085a2a9fe49da3d95d975cd6000e57a8bd73))
* **site:** icon theme switch, shared code and table blocks, measured spacing ([f766ea7](https://github.com/issamYahiaoui/agent-tool-confirm/commit/f766ea701f3325cc6e76712aa0e46889a0a8be1b))

## [0.5.1](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.5.0...v0.5.1) (2026-12-03)

## [0.5.0](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.4.0...v0.5.0) (2026-12-03)

### Features

* **example:** restyle the approve card with the shared tokens ([72e7664](https://github.com/issamYahiaoui/agent-tool-confirm/commit/72e766479742fd81b703fde462400b17033bdf1b))
* **site:** one monochrome style for the site, the playground and the 404 page ([d9b2b46](https://github.com/issamYahiaoui/agent-tool-confirm/commit/d9b2b468d9e0384106f402250d046a0dfcdf0c60))

## [0.4.0](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.3.0...v0.4.0) (2026-12-03)

### Features

* **site:** add a playground that runs the package in the browser ([b9004aa](https://github.com/issamYahiaoui/agent-tool-confirm/commit/b9004aad58ed1b075f6226819c772533740d2308))

## [0.3.0](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.2.0...v0.3.0) (2026-12-03)

### Features

* **mcp:** countersign destructive tools in @nestjs/mcp servers ([ba035b0](https://github.com/issamYahiaoui/agent-tool-confirm/commit/ba035b02c3ac6a5a429353114452bdb6945cdf37))
* **mcp:** countersign destructive tools in FastMCP servers ([00575b0](https://github.com/issamYahiaoui/agent-tool-confirm/commit/00575b0d455f0d56fb4addf612164b59e3f15a61))

## [0.2.0](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.1.0...v0.2.0) (2026-12-02)

### Features

* **core:** bind a token to its approver with an optional audience ([3376776](https://github.com/issamYahiaoui/agent-tool-confirm/commit/33767766f1a98249dca8d5dc1f0d9f07e1fd731f))
* **integrations:** accept an audience resolver in the NestJS guard and FastAPI dependency ([77c06f5](https://github.com/issamYahiaoui/agent-tool-confirm/commit/77c06f5152fce010fff8c552eee181acea4ed1b9))

### Bug Fixes

* **site:** retry the smoke test while a new workers.dev route comes up ([4e1ab3e](https://github.com/issamYahiaoui/agent-tool-confirm/commit/4e1ab3e4fbc3e5ebee888d9170ecf5e1d30a42f8))

## [0.1.0](https://github.com/issamYahiaoui/agent-tool-confirm/compare/v0.0.0...v0.1.0) (2026-12-02)

### Features

* **examples:** add a FastAPI backend with the same routes and token format ([c9a7f26](https://github.com/issamYahiaoui/agent-tool-confirm/commit/c9a7f261b3b706ce1e0cc21a6651b7f0b160573e))
* **examples:** add a NestJS backend with the guard and a scripted agent ([2db73a0](https://github.com/issamYahiaoui/agent-tool-confirm/commit/2db73a086174dfcc85d2c3a91369272e57847fd4))
* **examples:** add a Next.js approve or reject card over both backends ([57f097e](https://github.com/issamYahiaoui/agent-tool-confirm/commit/57f097e035694ac56620bc7f6fbe5e22b5c4ff80))
* **examples:** reset the scripted agent with the demo ([0f40c32](https://github.com/issamYahiaoui/agent-tool-confirm/commit/0f40c32645be3381302db6d4490c7d0daea4d085))
* **example:** trace tool executions and count approval decisions in the FastAPI backend ([2c75786](https://github.com/issamYahiaoui/agent-tool-confirm/commit/2c75786a0800e9e754c9860b74040c095e52080d))
* **example:** trace tool executions and count approval decisions in the NestJS backend ([fcd4865](https://github.com/issamYahiaoui/agent-tool-confirm/commit/fcd4865bdad56b6fef98e177328f8b448bc6f474))
* **obs:** add the obs compose profile with grafana/otel-lgtm and the approvals dashboard ([6a59094](https://github.com/issamYahiaoui/agent-tool-confirm/commit/6a590941ac60f5d4fb4019744008c82ff4d2098c))
* **python:** add a SQL spent-token store and FastAPI dependency ([1ffe4a7](https://github.com/issamYahiaoui/agent-tool-confirm/commit/1ffe4a758d5ca3b476b784df4fa8ae394cd80d56))
* **python:** core with the same API and byte-identical tokens ([2ad29a6](https://github.com/issamYahiaoui/agent-tool-confirm/commit/2ad29a607ea20b97a56ae04ab5de57598450034b))
* **ts:** add a NestJS guard, decorator and module ([a611034](https://github.com/issamYahiaoui/agent-tool-confirm/commit/a611034c15a3813edd65e681cf7c20b2ced3de12))
* **ts:** add a Postgres spent-token store on Drizzle with migrations ([074d0fd](https://github.com/issamYahiaoui/agent-tool-confirm/commit/074d0fd874a81fbcdff7c4cb65cf2d01fb5a93c1))
* **ts:** sign tool calls at preview and release them once at confirm ([e4a2f3e](https://github.com/issamYahiaoui/agent-tool-confirm/commit/e4a2f3e6c1333d9ee2ad1cbc4a737d88c9f71f62))

### Bug Fixes

* **example:** flush the FastAPI telemetry status line so container logs show it ([5b94e7f](https://github.com/issamYahiaoui/agent-tool-confirm/commit/5b94e7f1e6836516f8360fed84a7c39d8b4a80a7))
* **python:** ship py.typed so type checkers see the package types ([5bc728c](https://github.com/issamYahiaoui/agent-tool-confirm/commit/5bc728c8568e81c541ac5bb80fb12e078738eba2))
* **stats:** count only tracked files so local build output never changes the numbers ([66fa0a2](https://github.com/issamYahiaoui/agent-tool-confirm/commit/66fa0a2c0878db76104a81632c082ff451b00659))

All notable changes are recorded here by semantic-release when commits land on `main`.
Versions stay below 1.0.0 until the public API is stable.

## Unreleased

### Features

- TypeScript core: `preview`, `inspect`, `confirm` and `reject` over HMAC-SHA256 and Ed25519 tokens, with a single-use spent-token store port and an in-memory store.
- Python core with the same API, producing byte-identical tokens, checked against shared cross-language vectors.
- Postgres spent-token stores: Drizzle (TypeScript) and SQLAlchemy (Python) over one shared table and migration.
- NestJS guard, decorator and module; FastAPI dependency; the same error codes and HTTP statuses in both.
- Example: Next.js approve or reject card driving a NestJS backend and a FastAPI backend, with `docker compose up`.
