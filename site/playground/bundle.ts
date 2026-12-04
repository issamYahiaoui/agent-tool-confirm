// Bundles the playground for the browser from the agent-tool-confirm source, through the package's
// `web` entry point. Nothing there needs Node: keys sign with Web Crypto, so there are no shims.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build, type BuildOptions, type Plugin } from 'esbuild';
import { head, header } from '../layout.ts';

const HERE = new URL('.', import.meta.url).pathname;
const CORE = new URL('../../ts/src/web.ts', import.meta.url).pathname;

/** Points the package's `web` entry at its source, so the page always runs the current code. */
const browserCore: Plugin = {
  name: 'countersign-browser',
  setup(builder) {
    builder.onResolve({ filter: /^agent-tool-confirm\/web$/ }, () => ({ path: CORE }));
  },
};

/** esbuild settings shared by the page and by the test that runs the vectors through the bundle. */
export function browserBuildOptions(entry: string, outfile: string): BuildOptions {
  return {
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    plugins: [browserCore],
    logLevel: 'warning',
  };
}

/** Writes index.html, playground.css and playground.js into `outDir`. */
export async function bundlePlayground(outDir: string, version: string): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  await build(browserBuildOptions(join(HERE, 'app.ts'), join(outDir, 'playground.js')));
  const html = readFileSync(join(HERE, 'index.html'), 'utf8')
    .replace(
      '{{head}}',
      head({
        title: 'Countersign playground',
        description:
          'Sign a destructive agent tool call, approve it once, and watch tampering, replay and expiry get refused. Runs in your browser.',
        sheets: ['/ink.css', '/countersign.css'],
      }),
    )
    .replace('{{header}}', header('playground'))
    .replaceAll('{{version}}', version);
  writeFileSync(join(outDir, 'index.html'), html);
  copyFileSync(join(HERE, 'playground.css'), join(outDir, 'playground.css'));
}
