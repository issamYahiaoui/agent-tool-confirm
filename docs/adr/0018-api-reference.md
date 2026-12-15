# 0018. An API reference generated into the site

Status: accepted · 2026-12-15

## Context

The site rendered the README only. The README shows how to use each part, but not every
option, return type and error class, and readers of a security library want the exact
signatures. Both packages already document their exports in doc comments and docstrings.

## Decision

Generate the reference from the source on every site build and serve it at `/api/`, one page
per import path: the six TypeScript entry points (`agent-tool-confirm`, `/web`, `/drizzle`,
`/redis`, `/nestjs`, `/mcp`) and the six public Python modules.

- TypeScript: TypeDoc with `typedoc-plugin-markdown`, one Markdown file per entry point
  (`router: module`). TypeDoc reads the same `tsconfig.build.json` that builds the package.
- Python: pdoc's documentation model (`pdoc.doc`) reads the modules, so signatures,
  annotations, defaults and attribute docstrings come from pdoc; `python/scripts/api_reference.py`
  writes them as Markdown with pdoc's default rules for what is public.
- The site renders both Markdown outputs with the same renderer as the home page, so code,
  tables and headings use the shared blocks, both themes and the same spacing. The tools'
  own HTML themes are not used: they bring their own colours, fonts and navigation, and the
  reference would look like a different site.
- Heading ids follow GitHub's rule (underscores kept, repeats numbered `-1`, `-2`), which is
  what TypeDoc assumes when it writes links between declarations.
- Source links point at the release tag (`v<version>`), which exists by the time the deploy
  job builds the site. TypeDoc runs without git, so the build does not depend on clone depth.

## How it is checked

- The site build fails if TypeDoc reports any warning, such as a type in a public signature
  that is not exported. Fixing those warnings exported `DecodedToken`, `AnyPgDatabase` and
  `CountersignMcpOptions`.
- Unit tests cover the link rewriting, the heading ids, and the Python generator (every
  export of `agent_tool_confirm.__all__` appears, private names and `typing` constructors do
  not).
- A Playwright spec opens the index, a TypeScript page and a Python page at desktop and phone
  sizes, checks that every in-page link resolves, and that the page never scrolls sideways.
  It runs in CI against the built site and after deploy against the live one.
- The post-deploy smoke test fetches one page per language and checks the source links name
  the released version.

## Consequences

- Building the site needs `uv` as well as Node, because pdoc imports the Python package with
  all its extras. CI and the deploy job install it.
- The reference covers exactly what the packages export. Internal modules are not listed,
  and a missing doc comment shows as a bare signature rather than being hidden.
