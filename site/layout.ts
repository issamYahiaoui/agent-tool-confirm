// The <head> tags and the header every page of the site shares.

const REPO = 'https://github.com/issamYahiaoui/agent-tool-confirm';
const ALL_PROJECTS = 'https://agent-stack.mr-issam-yahiaoui.workers.dev';

export type Section = 'home' | 'playground' | 'api' | 'none';

function escape(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
}

/**
 * Meta tags, the favicon, the stylesheets and the two scripts: theme.js blocks so a saved light
 * theme applies before the first paint, and ink.js (deferred) adds the theme switch, copy buttons,
 * highlighting, JSON trees and table sorting.
 */
export function head(page: { title: string; description: string; sheets: string[] }): string {
  return [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escape(page.title)}</title>`,
    `<meta name="description" content="${escape(page.description)}">`,
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    ...page.sheets.map((sheet) => `<link rel="stylesheet" href="${sheet}">`),
    '<script src="/theme.js"></script>',
    '<script src="/ink.js" defer></script>',
  ].join('\n');
}

/** The project name, then the playground, the API reference, all projects and GitHub, and the theme switch last. */
export function header(current: Section): string {
  const here = (section: Section) => (section === current ? ' aria-current="page"' : '');
  return `<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
<a class="brand" href="/"${here('home')}>Countersign</a>
<nav aria-label="Main">
<a href="/playground/"${here('playground')}>Playground</a>
<a href="/api/"${here('api')}>API</a>
<a href="${ALL_PROJECTS}" data-keep>All projects</a>
<a href="${REPO}" data-keep>GitHub</a>
</nav>
<button class="theme" type="button" aria-label="Light theme"></button>
</div></header>`;
}
