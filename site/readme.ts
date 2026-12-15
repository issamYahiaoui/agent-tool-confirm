// Turns the README into the home page body. Code becomes a titled block that ink.js highlights and
// gives a copy button; JSON becomes a folding tree; tables become sortable data tables with numbers
// aligned right; running text keeps the shared docs style.
import { Marked, type Tokens } from 'marked';

const REPO_BLOB = 'https://github.com/issamYahiaoui/agent-tool-confirm/blob/main/';

/** Fence language -> [ink.js grammar, caption]. Unknown languages are shown as plain text. */
const LANGUAGES: Record<string, [string, string]> = {
  ts: ['ts', 'TypeScript'],
  typescript: ['ts', 'TypeScript'],
  js: ['ts', 'JavaScript'],
  python: ['python', 'Python'],
  py: ['python', 'Python'],
  bash: ['sh', 'Shell'],
  sh: ['sh', 'Shell'],
  shell: ['sh', 'Shell'],
  yaml: ['yaml', 'YAML'],
  diff: ['diff', 'Diff'],
  mermaid: ['', 'Diagram source (Mermaid)'],
};

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** A column is numeric when every filled cell starts with a number, like "365 bytes" or "97.88%". */
function numericColumns(rows: Tokens.TableCell[][], width: number): boolean[] {
  return Array.from({ length: width }, (_, i) => {
    const cells = rows.map((row) => row[i]?.text.trim() ?? '').filter((text) => text !== '');
    return cells.length > 0 && cells.every((text) => /^[-+]?\d/.test(text));
  });
}

/** A heading's anchor: lower case, punctuation dropped (not `_` or `-`), spaces as dashes. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/&[a-z]+;|&#\d+;/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

function uniqueId(base: string, seen: Map<string, number>): string {
  let count = seen.get(base);
  if (count === undefined) {
    seen.set(base, 0);
    return base;
  }
  let id: string;
  do {
    count += 1;
    id = `${base}-${count}`;
  } while (seen.has(id));
  seen.set(base, count);
  seen.set(id, 0);
  return id;
}

function block(caption: string, inner: string): string {
  return `<figure class="block"><figcaption>${escapeHtml(caption)}</figcaption>${inner}</figure>\n`;
}

/** Renders README markdown as page HTML with the shared blocks. */
export function renderMarkdown(markdown: string): string {
  // The nearest heading names a table's block, so a reader sees what it is before reading it.
  let heading = '';
  // Ids follow GitHub's rule, so links written for GitHub or by TypeDoc land on the same heading:
  // a repeated heading gets -1, -2 and so on.
  const seen = new Map<string, number>();
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth }) {
        const text = this.parser.parseInline(tokens);
        heading = text.replace(/<[^>]+>/g, '');
        const id = uniqueId(slug(heading), seen);
        return `<h${depth} id="${id}">${text}</h${depth}>\n`;
      },
      code({ text, lang }) {
        const name = (lang ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
        if (name === 'json') return block('JSON', `<pre class="json">${escapeHtml(text)}</pre>`);
        const [grammar, caption] = LANGUAGES[name] ?? ['', name ? name : 'Text'];
        const attribute = grammar ? ` data-lang="${grammar}"` : '';
        return block(caption, `<pre><code${attribute}>${escapeHtml(text)}</code></pre>`);
      },
      table(token) {
        const numeric = numericColumns(token.rows, token.header.length);
        const cell = (tag: 'th' | 'td', item: Tokens.TableCell, i: number) =>
          `<${tag}${numeric[i] ? ' class="num"' : ''}>${this.parser.parseInline(item.tokens)}</${tag}>`;
        const head = `<tr>${token.header.map((item, i) => cell('th', item, i)).join('')}</tr>`;
        const body = token.rows
          .map((row) => `<tr>${row.map((item, i) => cell('td', item, i)).join('')}</tr>`)
          .join('\n');
        const table = `<div class="scroll"><table class="data"><thead>${head}</thead><tbody>\n${body}\n</tbody></table></div>`;
        return block(heading || 'Table', table);
      },
    },
  });
  return marked.parse(markdown, { async: false });
}

/** The README without what only makes sense on GitHub, with links that work from the site. */
export function readmeForSite(readme: string): string {
  return (
    readme
      .replace(/<!-- SERIES:START -->[\s\S]*<!-- SERIES:END -->/, '')
      // Generated-section markers: a line that starts with one would render as raw HTML, not text.
      .replace(/<!-- [A-Z]+:(START|END) -->/g, '')
      // The site has its own header; the banner and the badges are for GitHub.
      .replace(/<p align="center">\s*<img src="assets\/banner-light[\s\S]*?<\/p>\n*/, '')
      .replace(/^\[?!\[[^\]]*\]\(https:\/\/(img\.shields\.io|github\.com\/[^)]*badge\.svg)[^\n]*\n/gm, '')
      .replace(/^# [^\p{L}\p{N}\s]+\s*/mu, '# ')
      .replace(/\]\((assets|docs)\/([\w.-]+\.(gif|png|mp4|svg))\)/g, '](media/$2)')
      .replace(/src="(assets|docs)\/([\w.-]+)"/g, 'src="media/$2"')
      .replace(/href="(assets|docs)\/([\w.-]+)"/g, 'href="media/$2"')
      .replace(/\]\((?!https?:|#|media\/)([^)]+)\)/g, `](${REPO_BLOB}$1)`)
  );
}
