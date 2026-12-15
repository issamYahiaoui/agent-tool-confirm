// Builds site/public: the README as a page, the demo, the walkthrough video, the numbers, the
// in-browser playground at /playground/ and the API reference at /api/. Every page shares ink.css, ink.js, the fonts,
// countersign.css and theme.js.
//   node site/build.ts [version]
// The API reference runs TypeDoc and, through `uv`, pdoc: run `make install` first.
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { apiPages, writeApiPages } from './api.ts';
import { bundlePlayground } from './playground/bundle.ts';
import { header, head } from './layout.ts';
import { readmeForSite, renderMarkdown } from './readme.ts';

const ROOT = new URL('..', import.meta.url).pathname;
const SITE = join(ROOT, 'site');
const OUT = join(SITE, 'public');
const pkg = JSON.parse(readFileSync(join(ROOT, 'ts/package.json'), 'utf8')) as { version: string };
const version = process.argv[2] ?? pkg.version;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'media'), { recursive: true });
const media = ['assets/demo.gif', 'assets/demo.png', 'docs/walkthrough.mp4'];
for (const file of media) copyFileSync(join(ROOT, file), join(OUT, 'media', file.split('/').pop() ?? file));
copyFileSync(join(SITE, 'favicon.svg'), join(OUT, 'favicon.svg'));
// ink.css, ink.js and the fonts (SIL Open Font License) are copied as they are; never edit them.
for (const sheet of ['ink.css', 'ink.js', 'countersign.css', 'page.css']) {
  copyFileSync(join(SITE, 'style', sheet), join(OUT, sheet));
}
cpSync(join(SITE, 'style', 'fonts'), join(OUT, 'fonts'), { recursive: true });
await build({
  entryPoints: [join(SITE, 'theme.ts')],
  outfile: join(OUT, 'theme.js'),
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  logLevel: 'warning',
});

const readme = readmeForSite(readFileSync(join(ROOT, 'README.md'), 'utf8'));

const walkthrough = `<h2 id="walkthrough">Walkthrough</h2>
<p>The main use case end to end, with captions.</p>
<video controls preload="metadata" poster="media/demo.png" width="1100" height="720" src="media/walkthrough.mp4">
  <a href="media/walkthrough.mp4">Download the walkthrough video</a>
</video>`;
// The README's "Try it in your browser" line becomes the page's one filled button, under the pitch.
const tryIt = `<p class="try chips"><a class="btn arrow" href="/playground/">Try it in your browser</a><a class="btn outline" href="https://github.com/issamYahiaoui/agent-tool-confirm">Source on GitHub</a></p>`;
const body = renderMarkdown(readme)
  .replace(
    /<p align="center"><strong><a href="[^"]*\/playground\/">Try it in your browser<\/a><\/strong>[\s\S]*?<\/p>\s*/,
    '',
  )
  .replace(/(<h1[^>]*>[^<]*<\/h1>\s*<p>[\s\S]*?<\/p>)/, `$1\n${tryIt}`)
  .replace(/(<h2[^>]*>Quickstart<\/h2>)/, `${walkthrough}\n$1`);

const footer = `<footer class="foot"><div class="wrap"><span>agent-tool-confirm v${version} · MIT</span><a href="https://github.com/issamYahiaoui/agent-tool-confirm">Source on GitHub</a></div></footer>`;

const html = `<!doctype html>
<html lang="en">
<head>
${head({
  title: 'Countersign · agent-tool-confirm',
  description:
    'Human approval for destructive agent tool calls: the model cannot change the arguments between preview and execution.',
  sheets: ['/ink.css', '/countersign.css', '/page.css'],
})}
</head>
<body>
${header('home')}
<main id="main" class="wrap article prose">
${body}
</main>
${footer}
</body>
</html>
`;
writeFileSync(join(OUT, 'index.html'), html);
writeFileSync(
  join(OUT, '404.html'),
  `<!doctype html>
<html lang="en">
<head>
${head({ title: 'Not found · Countersign', description: 'This page does not exist.', sheets: ['/ink.css', '/countersign.css', '/page.css'] })}
</head>
<body>
${header('none')}
<main id="main" class="wrap missing">
<h1>Not found</h1>
<p>There is no page at this address.</p>
<div class="chips"><a class="btn" href="/">Countersign home</a><a class="btn outline" href="/playground/">Playground</a></div>
</main>
${footer}
</body>
</html>
`,
);
// Source links point at the release tag, which exists by the time the deploy job builds the site.
writeApiPages(
  OUT,
  await apiPages(ROOT, `v${version}`),
  ({ title, description, body }) => `<!doctype html>
<html lang="en">
<head>
${head({ title, description, sheets: ['/ink.css', '/countersign.css', '/page.css'] })}
</head>
<body>
${header('api')}
<main id="main" class="wrap article prose api">
${body}
</main>
${footer}
</body>
</html>
`,
);
writeFileSync(join(OUT, 'version.txt'), `${version}\n`);
await bundlePlayground(join(OUT, 'playground'), version);
// The playground makes no network requests; the policy keeps it that way.
writeFileSync(
  join(OUT, '_headers'),
  `/playground/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
  Referrer-Policy: no-referrer
`,
);
console.log(`built site/public for v${version}`);
