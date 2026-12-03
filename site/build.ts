// Builds site/public: the README as a page, the demo, the walkthrough video, the numbers and the
// in-browser playground at /playground/.
//   node site/build.ts [version]
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { marked } from 'marked';
import { bundlePlayground } from './playground/bundle.ts';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, 'site/public');
const pkg = JSON.parse(readFileSync(join(ROOT, 'ts/package.json'), 'utf8')) as { version: string };
const version = process.argv[2] ?? pkg.version;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'media'), { recursive: true });
const media = [
  'assets/demo.gif',
  'assets/demo.png',
  'assets/logo-light.svg',
  'assets/banner-light.svg',
  'docs/walkthrough.mp4',
];
for (const file of media) copyFileSync(join(ROOT, file), join(OUT, 'media', file.split('/').pop() ?? file));

let readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
readme = readme
  .replace(/<!-- SERIES:START -->[\s\S]*<!-- SERIES:END -->/, '')
  .replace(/<img src="assets\/banner-dark\.svg[^>]*>\n?/, '')
  .replace(/assets\/banner-light\.svg#gh-light-mode-only/g, 'media/banner-light.svg')
  .replace(/\[!\[CI\][^\n]*\n/, '')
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
const body = (await marked.parse(readme)).replace(/(<h2[^>]*>Quickstart<\/h2>)/, `${walkthrough}\n$1`);

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Countersign · agent-tool-confirm</title>
<meta name="description" content="Human approval for destructive agent tool calls: the model cannot change the arguments between preview and execution.">
<link rel="icon" href="media/logo-light.svg" type="image/svg+xml">
<style>
  :root { color-scheme: light dark; --fg: #18181b; --bg: #fff; --muted: #52525b; --line: #e4e4e7; --code: #f4f4f5; --accent: #7c3aed; }
  @media (prefers-color-scheme: dark) { :root { --fg: #fafafa; --bg: #0d1117; --muted: #a1a1aa; --line: #27272a; --code: #161b22; --accent: #a78bfa; } }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.6 ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif; }
  main { max-width: 860px; margin: 0 auto; padding: 32px 16px 64px; }
  a { color: var(--accent); }
  img, video { max-width: 100%; height: auto; border-radius: 8px; }
  pre, code { font-family: ui-monospace, Menlo, monospace; font-size: 0.88em; background: var(--code); border-radius: 6px; }
  pre { padding: 12px 14px; overflow-x: auto; } code { padding: 1px 4px; } pre code { padding: 0; }
  table { border-collapse: collapse; width: 100%; display: block; overflow-x: auto; font-size: 0.9em; }
  th, td { border: 1px solid var(--line); padding: 6px 10px; text-align: left; vertical-align: top; }
  h1 { font-size: 2rem; } h2 { margin-top: 2.2em; border-bottom: 1px solid var(--line); padding-bottom: 4px; }
  footer { color: var(--muted); font-size: 0.85em; margin-top: 48px; }
</style>
</head>
<body>
<main>
${body}
<footer>agent-tool-confirm v${version} · MIT</footer>
</main>
</body>
</html>
`;
writeFileSync(join(OUT, 'index.html'), html);
writeFileSync(
  join(OUT, '404.html'),
  '<!doctype html><title>Not found</title><p>Not found. <a href="/">Countersign</a></p>\n',
);
writeFileSync(join(OUT, 'version.txt'), `${version}\n`);
await bundlePlayground(join(OUT, 'playground'), version);
// The playground makes no network requests; the policy keeps it that way.
writeFileSync(
  join(OUT, '_headers'),
  `/playground/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
  Referrer-Policy: no-referrer
`,
);
console.log(`built site/public for v${version}`);
