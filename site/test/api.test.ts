// The API reference pages: links between TypeDoc's Markdown files become links between site pages,
// and every module has a row on /api/.
import { describe, expect, it } from 'vitest';
import { API_MODULES, apiIndex, apiPath, siteMarkdown } from '../api.ts';
import { renderMarkdown, slug } from '../readme.ts';

const module = (importPath: string) => {
  const found = API_MODULES.find((m) => m.importPath === importPath);
  if (!found) throw new Error(importPath);
  return found;
};

describe('siteMarkdown', () => {
  it('names the page after the import path and points links at module folders', () => {
    const web = module('agent-tool-confirm/web');
    const markdown =
      '# web\n\nRe-exports [Countersign](index.md#countersign), see [Preview](web.md#preview).\n';
    expect(siteMarkdown(markdown, web)).toBe(
      '# agent-tool-confirm/web\n\nRe-exports [Countersign](../agent-tool-confirm/#countersign), see [Preview](#preview).\n',
    );
  });

  it('refuses a link to a module the site has no page for', () => {
    expect(() => siteMarkdown('[x](elsewhere.md)', module('agent-tool-confirm'))).toThrow(/unknown module/);
  });
});

describe('heading ids', () => {
  it('keep underscores and number repeated headings, as GitHub and TypeDoc do', () => {
    expect(slug('DEFAULT_KEY_RING_VARIABLE')).toBe('default_key_ring_variable');
    expect(slug('abstract CountersignError')).toBe('abstract-countersignerror');
    const html = renderMarkdown('### Parameters\n\n### Returns\n\n### Parameters\n\n### Parameters\n');
    expect(html.match(/id="[^"]+"/g)).toEqual([
      'id="parameters"',
      'id="returns"',
      'id="parameters-1"',
      'id="parameters-2"',
    ]);
  });
});

describe('apiIndex', () => {
  it('links every module of both packages', () => {
    const html = apiIndex();
    for (const m of API_MODULES) expect(html).toContain(`href="${apiPath(m)}"`);
    expect(new Set(API_MODULES.map(apiPath)).size).toBe(API_MODULES.length);
  });
});
