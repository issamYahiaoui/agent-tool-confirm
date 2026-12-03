// The <head> tags and the header every page of the site shares.

const REPO = 'https://github.com/issamYahiaoui/agent-tool-confirm';
const ALL_PROJECTS = 'https://agent-stack.mr-issam-yahiaoui.workers.dev';

export type Section = 'home' | 'playground' | 'none';

function escape(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
}

/** Meta tags, the favicon, the stylesheets and the theme script (blocking, so no flash). */
export function head(page: { title: string; description: string; sheets: string[] }): string {
  return [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escape(page.title)}</title>`,
    `<meta name="description" content="${escape(page.description)}">`,
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    ...page.sheets.map((sheet) => `<link rel="stylesheet" href="${sheet}">`),
    '<script src="/theme.js"></script>',
  ].join('\n');
}

/** The project name, the playground, GitHub and all projects, and the theme button. */
export function header(current: Section): string {
  const here = (section: Section) => (section === current ? ' aria-current="page"' : '');
  return `<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
<a class="brand" href="/"${here('home')}>Countersign</a>
<nav aria-label="Main">
<a href="/playground/"${here('playground')}>Playground</a>
<a href="${REPO}" data-keep>GitHub</a>
<a href="${ALL_PROJECTS}" data-keep>All projects</a>
</nav>
<button type="button" class="theme" id="theme" aria-label="Switch to the light theme">Light</button>
</div></header>`;
}
