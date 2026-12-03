// Builds site/public: the README as a page, the demo, the walkthrough video, the numbers and the
// in-browser playground at /playground/. Every page shares tokens.css, mono.css and theme.js.
//   node site/build.ts [version]
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';
import { marked } from 'marked';
import { bundlePlayground } from './playground/bundle.ts';
import { header, head } from './layout.ts';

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
for (const sheet of ['tokens.css', 'mono.css', 'page.css']) {
  copyFileSync(join(SITE, 'style', sheet), join(OUT, sheet));
}

// Self-hosted fonts (SIL Open Font License), taken from their Fontsource packages.
const FONTS: Record<string, string[]> = {
  '@fontsource/outfit': ['outfit-latin-500-normal.woff2', 'outfit-latin-600-normal.woff2'],
  '@fontsource/dm-sans': ['dm-sans-latin-400-normal.woff2', 'dm-sans-latin-500-normal.woff2'],
  '@fontsource/jetbrains-mono': ['jetbrains-mono-latin-400-normal.woff2'],
};
const require = createRequire(join(SITE, 'package.json'));
mkdirSync(join(OUT, 'fonts'), { recursive: true });
for (const [name, files] of Object.entries(FONTS)) {
  const dir = dirname(require.resolve(`${name}/package.json`));
  for (const file of files) copyFileSync(join(dir, 'files', file), join(OUT, 'fonts', file));
  copyFileSync(join(dir, 'LICENSE'), join(OUT, 'fonts', `${name.split('/')[1] ?? name}.LICENSE.txt`));
}
await build({
  entryPoints: [join(SITE, 'theme.ts')],
  outfile: join(OUT, 'theme.js'),
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  logLevel: 'warning',
});

let readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
readme = readme
  .replace(/<!-- SERIES:START -->[\s\S]*<!-- SERIES:END -->/, '')
  // The site has its own header; the banner and the badges are for GitHub.
  .replace(/<p align="center">\s*<img src="assets\/banner-light[\s\S]*?<\/p>\n*/, '')
  .replace(/^\[?!\[[^\]]*\]\(https:\/\/(img\.shields\.io|github\.com\/[^)]*badge\.svg)[^\n]*\n/gm, '')
  .replace(/^# [^\p{L}\p{N}\s]+\s*/mu, '# ')
  .replace(/\]\((assets|docs)\/([\w.-]+\.(gif|png|mp4|svg))\)/g, '](media/$2)')
  .replace(/src="(assets|docs)\/([\w.-]+)"/g, 'src="media/$2"')
  .replace(/href="(assets|docs)\/([\w.-]+)"/g, 'href="media/$2"')
  .replace(
    /\]\((?!https?:|#|media\/)([^)]+)\)/g,
    '](https://github.com/issamYahiaoui/agent-tool-confirm/blob/main/$1)',
  );

const walkthrough = `<h2 id="walkthrough">Walkthrough</h2>
<video controls preload="metadata" poster="media/demo.png" width="100%" src="media/walkthrough.mp4">
  <a href="media/walkthrough.mp4">Download the walkthrough video</a>
</video>`;
// The README's "Try it in your browser" line becomes the page's one filled button, under the pitch.
const tryIt = `<p class="try"><a class="btn" href="/playground/">Try it in your browser</a><a class="btn outline" href="https://github.com/issamYahiaoui/agent-tool-confirm">Source on GitHub</a></p>`;
const body = (await marked.parse(readme))
  .replace(
    /<p align="center"><strong><a href="[^"]*\/playground\/">Try it in your browser<\/a><\/strong>[\s\S]*?<\/p>\s*/,
    '',
  )
  .replace(/(<h1>[^<]*<\/h1>\s*<p>[\s\S]*?<\/p>)/, `$1\n${tryIt}`)
  .replace(/(<h2[^>]*>Quickstart<\/h2>)/, `${walkthrough}\n$1`);

const html = `<!doctype html>
<html lang="en">
<head>
${head({
  title: 'Countersign · agent-tool-confirm',
  description:
    'Human approval for destructive agent tool calls: the model cannot change the arguments between preview and execution.',
  sheets: ['/tokens.css', '/mono.css', '/page.css'],
})}
</head>
<body>
${header('home')}
<main id="main" class="wrap article">
${body}
</main>
<footer class="foot"><div class="wrap"><span>agent-tool-confirm v${version} · MIT</span><a href="https://github.com/issamYahiaoui/agent-tool-confirm">Source on GitHub</a></div></footer>
</body>
</html>
`;
writeFileSync(join(OUT, 'index.html'), html);
writeFileSync(
  join(OUT, '404.html'),
  `<!doctype html>
<html lang="en">
<head>
${head({ title: 'Not found · Countersign', description: 'This page does not exist.', sheets: ['/tokens.css', '/mono.css', '/page.css'] })}
</head>
<body>
${header('none')}
<main id="main" class="wrap missing">
<h1>Not found</h1>
<p>There is no page at this address.</p>
<div class="chips"><a class="btn" href="/">Countersign home</a><a class="btn outline" href="/playground/">Playground</a></div>
</main>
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
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
  Referrer-Policy: no-referrer
`,
);
console.log(`built site/public for v${version}`);
