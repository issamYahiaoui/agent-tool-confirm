# 0010. One monochrome style for every page

Status: accepted · 2026-12-03, amended 2026-12-06

## Context

The project has four web pages: the site (the README rendered), the playground, the 404 page and
the Next.js approve card in the example. Each had grown its own palette: a violet accent on the
site and the playground, green and red for accepted and refused, Tailwind's zinc greys on the
card. The pages did not look like one project, and the meaning of a refusal depended on telling
red from green.

## Decision

- One shared stylesheet, `site/style/ink.css`, its script `site/style/ink.js` and its fonts in
  `site/style/fonts/`: black, white and neutral greys only, plus the header, buttons, chips, cards,
  fields, states and blocks. They are verbatim copies, never edited here; `site/style/SHA256SUMS` pins it and a test fails if it
  drifts. To take a newer version, replace the files and regenerate the sums.
- Project rules live beside it in `countersign.css` (shared by the site and the playground),
  `page.css` (home and 404) and `playground.css`, and use its variables only. The example imports
  `ink.css` from its global stylesheet and maps Tailwind's colours to its tokens, with the default
  palette removed (`--color-*: initial`), so a class like `bg-red-50` produces nothing.
- Dark is the default whatever the visitor's system prefers. An icon button in the header (a sun
  in dark, a moon in light, no text) switches to light by setting `data-theme="light"` on
  `<html>`, and the choice is kept in `localStorage.theme`. A small script in `<head>` applies a
  saved choice before the first paint. Other small controls, such as clearing the playground's
  log, are 44px icon buttons with an `aria-label`.
- Code, JSON and tables use the shared blocks: a titled frame with a copy button. `ink.js` adds
  colour-free highlighting, folding JSON trees and sortable data tables; the home page renders
  README code fences and tables into these blocks (`site/readme.ts`), and the playground shows the
  decoded token payload as a JSON tree. The example renders the same markup and classes in React.
- Spacing comes only from the scale 4, 8, 12, 16, 24, 32, 40, 60, 88. Every page has one left and
  one right content edge shared by the brand, headings, text, blocks and the theme icon; a section
  starts 88px after the last, its heading sits 12px above its intro, and blocks sit 24px from the
  text around them. These are measured in a browser at 375, 768 and 1440px.
- A state is a shape plus a word: a filled disc for accepted, a diamond and a dashed border for
  refused, a half disc for waiting, a ring for neutral. It survives greyscale, print and colour
  blindness.
- Outfit for headings, DM Sans for text, JetBrains Mono for code and tokens, all under the SIL Open
  Font License (`site/style/fonts/OFL.txt`). They are served from the project's own site, so the
  pages make no third-party requests and the playground's content security policy only adds
  `font-src 'self'` and `img-src data:` for the inline icon masks.
- Pill buttons, hairline borders, no shadows. One filled button per view.
- `site/test/palette.test.ts` fails on any colour with a hue in a stylesheet, in page code or in
  a default Tailwind palette class, and checks 4.5:1 for text and 3:1 for control outlines on
  every surface in both themes.

## Consequences

- The demo GIF and the walkthrough video show the new look after the next release, since CI
  records them from the running example.
- The README banner, logo and social image keep their own colours: they are for GitHub, not for
  the pages. The site drops the banner and the badges and shows its own header instead.
- The fonts are committed files, not packages, so neither the site nor the example web app gains
  a dependency. The library packages are unchanged.
- The example's Docker image copies `site/style/` so the web build can import the stylesheet and
  its fonts.

## Amended 2026-12-06

The shared stylesheet now has one violet accent (`--accent`, `--accent-hover`, `--on-accent`), used
only on the primary button, the current nav item and the focus ring. Everything else stays black, white and
grey, and states keep their shape and word. `site/test/palette.test.ts` allows the accent's four
values and still fails on any other colour with a hue.
