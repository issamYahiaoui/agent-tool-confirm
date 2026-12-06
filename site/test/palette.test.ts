// Every page shares one palette: black, white and neutral greys. These checks keep it that way and
// keep text and control outlines readable in both themes.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('../../', import.meta.url).pathname;
const SKIP = new Set(['node_modules', '.next', 'public', 'dist', '.wrangler', 'coverage']);

function files(dir: string, pattern: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name)) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path, pattern);
    return pattern.test(name) ? [path] : [];
  });
}

/** Colour literals: #rgb, #rrggbb (with optional alpha), and rgb()/rgba(). */
function colours(text: string): string[] {
  const hex = text.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
  const rgb = text.match(/rgba?\([^)]*\)/g) ?? [];
  return [...hex, ...rgb];
}

function channels(colour: string): number[] {
  if (colour.startsWith('rgb')) return (colour.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
  let hex = colour.slice(1);
  if (hex.length === 3 || hex.length === 4) hex = hex.replace(/^(.)(.)(.).*/, '$1$1$2$2$3$3');
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

// The design system's one accent (violet: primary button, current nav item, focus ring) is the only hue allowed.
const ACCENT = new Set(['#a78bfa', '#c4b5fd', '#6d28d9', '#5b21b6']);

const stylesheets = [...files(join(ROOT, 'site'), /\.css$/), ...files(join(ROOT, 'examples/web'), /\.css$/)];
const styledCode = [
  ...files(join(ROOT, 'site'), /\.(ts|html|svg)$/),
  ...files(join(ROOT, 'examples/web'), /\.tsx?$/),
  join(ROOT, 'demo/record.ts'),
];

describe('palette', () => {
  it('finds the stylesheets', () => {
    expect(stylesheets.map((f) => relative(ROOT, f))).toEqual(
      expect.arrayContaining([
        'site/style/ink.css',
        'site/style/countersign.css',
        'site/style/page.css',
        'site/playground/playground.css',
        'examples/web/app/globals.css',
      ]),
    );
  });

  it('has no colour with a hue in any stylesheet', () => {
    const hued = stylesheets.flatMap((file) =>
      colours(readFileSync(file, 'utf8'))
        .filter((c) => new Set(channels(c)).size > 1 && !ACCENT.has(c.toLowerCase()))
        .map((c) => `${relative(ROOT, file)}: ${c}`),
    );
    expect(hued).toEqual([]);
  });

  it('has no colour with a hue in page code, and no default palette class', () => {
    const palette =
      /\b(?:bg|text|border|ring|fill|stroke|outline|from|to|via)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d/g;
    const problems = styledCode.flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      const literal = (text.match(/rgba?\([^)]*\)|(?:fill|stroke|color)="#[0-9a-fA-F]{3,8}"/g) ?? [])
        .map((c) => c.replace(/^[a-z]+="/, '').replace(/"$/, ''))
        .filter((c) => new Set(channels(c)).size > 1);
      return [...literal, ...(text.match(palette) ?? [])].map((c) => `${relative(ROOT, file)}: ${c}`);
    });
    expect(problems).toEqual([]);
  });
});

describe('contrast', () => {
  function luminance(hex: string): number {
    const [r, g, b] = channels(hex).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function ratio(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
  }

  const css = readFileSync(join(ROOT, 'site/style/ink.css'), 'utf8');
  const blocks = css.split('[data-theme="light"]');
  const themes = { dark: blocks[0] ?? '', light: blocks[1] ?? '' };

  for (const [theme, block] of Object.entries(themes)) {
    const token = (name: string): string => {
      const found = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(block)?.[1];
      if (!found) throw new Error(`--${name} missing in the ${theme} theme`);
      return found;
    };
    const surfaces = ['page', 'fill', 'fill-2'];

    it(`${theme}: text tokens reach 4.5:1 on every surface`, () => {
      for (const text of ['ink', 'ink-secondary', 'ink-meta']) {
        for (const surface of surfaces) {
          expect(ratio(token(text), token(surface)), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      expect(ratio(token('on-ink'), token('ink'))).toBeGreaterThanOrEqual(4.5);
    });

    it(`${theme}: control outlines reach 3:1 on every surface`, () => {
      for (const surface of surfaces) {
        expect(
          ratio(token('line-strong'), token(surface)),
          `line-strong on ${surface}`,
        ).toBeGreaterThanOrEqual(3);
      }
    });
  }
});

describe('shared stylesheet', () => {
  // ink.css, ink.js and the fonts are copied unchanged from the shared design system. Project rules go in
  // countersign.css; to take a newer version, replace the files and regenerate SHA256SUMS.
  it('is an unedited copy', () => {
    const dir = join(ROOT, 'site/style');
    const sums = readFileSync(join(dir, 'SHA256SUMS'), 'utf8').trim().split('\n');
    expect(sums.length).toBe(8);
    for (const line of sums) {
      const [sum, name] = line.split(/\s+/) as [string, string];
      const actual = createHash('sha256')
        .update(readFileSync(join(dir, name)))
        .digest('hex');
      expect(actual, name).toBe(sum);
    }
  });
});
