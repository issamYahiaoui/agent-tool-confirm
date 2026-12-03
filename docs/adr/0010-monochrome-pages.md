# 0010. One monochrome style for every page

Status: accepted · 2026-12-03

## Context

The project has four web pages: the site (the README rendered), the playground, the 404 page and
the Next.js approve card in the example. Each had grown its own palette: a violet accent on the
site and the playground, green and red for accepted and refused, Tailwind's zinc greys on the
card. The pages did not look like one project, and the meaning of a refusal depended on telling
red from green.

## Decision

- One set of tokens, `site/style/tokens.css`: black, white and neutral greys only. The site and
  the playground link it; the example imports the same file from its global stylesheet and maps
  Tailwind's colours to those tokens, with the default palette removed (`--color-*: initial`), so
  a class like `bg-red-50` produces nothing.
- Dark is the default whatever the visitor's system prefers. A button in the header switches to
  light by setting `data-theme="light"` on `<html>`, and the choice is kept in `localStorage`. A
  small script in `<head>` applies a saved choice before the first paint.
- A state is a shape plus a word: a filled disc for accepted, a diamond and a dashed border for
  refused, a half disc for waiting, a ring for neutral. It survives greyscale, print and colour
  blindness.
- Outfit for headings, DM Sans for text, JetBrains Mono for code and tokens, all under the SIL Open
  Font License. They are self-hosted from their Fontsource packages, so the pages make no
  third-party requests and the playground's content security policy only adds `font-src 'self'`.
- Pill buttons, hairline borders, no shadows. One filled button per view.
- `site/test/palette.test.ts` fails on any colour with a hue in a stylesheet, in page code or in
  a default Tailwind palette class, and checks 4.5:1 for text and 3:1 for control outlines on
  every surface in both themes.

## Consequences

- The demo GIF and the walkthrough video show the new look after the next release, since CI
  records them from the running example.
- The README banner, logo and social image keep their own colours: they are for GitHub, not for
  the pages. The site drops the banner and the badges and shows its own header instead.
- Three font packages are new development dependencies of the site and runtime dependencies of
  the example web app. The library packages are unchanged.
