// The home page renders the README with the shared blocks: code, JSON and tables never appear bare.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readmeForSite, renderMarkdown } from '../readme.ts';

describe('renderMarkdown', () => {
  it('puts code in a titled block with its language for highlighting', () => {
    const html = renderMarkdown('```ts\nconst a = "<b>";\n```\n');
    expect(html).toBe(
      '<figure class="block"><figcaption>TypeScript</figcaption><pre><code data-lang="ts">const a = &quot;&lt;b&gt;&quot;;</code></pre></figure>\n',
    );
  });

  it('shows JSON as a tree source and unknown languages as plain text', () => {
    expect(renderMarkdown('```json\n{"a": 1}\n```\n')).toContain(
      '<pre class="json">{&quot;a&quot;: 1}</pre>',
    );
    expect(renderMarkdown('```\nplain\n```\n')).toContain('<figcaption>Text</figcaption><pre><code>plain');
  });

  it('turns a table into a data table named after its heading, numbers aligned right', () => {
    const html = renderMarkdown(
      '## Error codes\n\n| Code | Status |\n|---|---|\n| `spent` | 409 |\n| `expired` | 410 |\n',
    );
    expect(html).toContain('<h2 id="error-codes">Error codes</h2>');
    expect(html).toContain(
      '<figure class="block"><figcaption>Error codes</figcaption><div class="scroll"><table class="data">',
    );
    expect(html).toContain('<th class="num">Status</th>');
    expect(html).toContain('<td><code>spent</code></td><td class="num">409</td>');
  });

  it('leaves no bare <pre> or table in the real README', () => {
    const html = renderMarkdown(
      readmeForSite(readFileSync(join(import.meta.dirname, '../../README.md'), 'utf8')),
    );
    const pres = html.match(/<pre[^>]*>/g) ?? [];
    const blocks = html.match(/<figure class="block">/g) ?? [];
    expect(pres.length).toBeGreaterThan(0);
    expect(blocks.length).toBeGreaterThanOrEqual(pres.length);
    expect(html).not.toMatch(/<table>/);
    expect(html).not.toContain('SERIES:START');
    expect(html).toMatch(/<h2 id="headline-number">Headline number<\/h2>\s*<p>Signing/);
  });
});
