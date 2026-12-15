// The API reference: TypeDoc output for the TypeScript package and pdoc output for the Python
// package, both as Markdown, rendered into the site's own layout so the reference uses the same
// blocks, type and themes as every other page.
//   /api/                       both packages, one row per import path
//   /api/typescript/<module>/   one page per package entry point
//   /api/python/<module>/       one page per public Python module
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application } from 'typedoc';
import { escapeHtml, renderMarkdown } from './readme.ts';

const REPO = 'https://github.com/issamYahiaoui/agent-tool-confirm';

export interface ApiModule {
  language: 'typescript' | 'python';
  /** What a user writes in an import. */
  importPath: string;
  /** URL segment under /api/<language>/. */
  slug: string;
  /** Name of the Markdown file the generator writes, without `.md`. */
  file: string;
  summary: string;
}

/** TypeDoc names a module after its entry file or folder (`file`); the URL uses the import path. */
function typescript(file: string, importPath: string, summary: string): ApiModule {
  const slug = importPath.split('/').pop() ?? importPath;
  return { language: 'typescript', file, slug, importPath, summary };
}

/** The Python generator names each file after the module's import path. */
function python(importPath: string, summary: string): ApiModule {
  return { language: 'python', file: importPath, slug: importPath, importPath, summary };
}

const TYPESCRIPT = [
  typescript(
    'index',
    'agent-tool-confirm',
    'Node entry point: everything in /web plus synchronous node:crypto keys.',
  ),
  typescript(
    'web',
    'agent-tool-confirm/web',
    'Workers, Deno and browsers: Web Crypto keys, no Node built-ins.',
  ),
  typescript('drizzle', 'agent-tool-confirm/drizzle', 'Spent-token store on Postgres through Drizzle.'),
  typescript('redis', 'agent-tool-confirm/redis', 'Spent-token store on Redis with SET NX.'),
  typescript('nestjs', 'agent-tool-confirm/nestjs', 'NestJS module, guard and decorators.'),
  typescript(
    'mcp',
    'agent-tool-confirm/mcp',
    'Wraps destructive MCP tools behind a preview and a confirm tool.',
  ),
];

const PYTHON = [
  python('agent_tool_confirm', 'Async and sync front ends, HMAC keys, key rings, the in-memory store.'),
  python('agent_tool_confirm.ed25519', 'Ed25519 keys. Needs the ed25519 extra.'),
  python('agent_tool_confirm.sql', 'SQL spent-token stores, async and sync. Needs the postgres extra.'),
  python('agent_tool_confirm.redis', 'Spent-token store on Redis. Needs the redis extra.'),
  python('agent_tool_confirm.fastapi', 'FastAPI dependency. Needs the fastapi extra.'),
  python('agent_tool_confirm.mcp', 'FastMCP integration. Needs the mcp extra.'),
];

export const API_MODULES: readonly ApiModule[] = [...TYPESCRIPT, ...PYTHON];

const LANGUAGE_NAME = { typescript: 'TypeScript', python: 'Python' } as const;

export function apiPath(module: ApiModule): string {
  return `/api/${module.language}/${module.slug}/`;
}

/** Runs TypeDoc with the Markdown plugin: one file per entry point, named after it. */
async function typescriptMarkdown(root: string, out: string, ref: string): Promise<void> {
  const app = await Application.bootstrapWithPlugins({
    entryPoints: [
      'src/index.ts',
      'src/web.ts',
      'src/drizzle/index.ts',
      'src/redis/index.ts',
      'src/nestjs/index.ts',
      'src/mcp/index.ts',
    ].map((entry) => join(root, 'ts', entry)),
    tsconfig: join(root, 'ts', 'tsconfig.build.json'),
    plugin: ['typedoc-plugin-markdown'],
    out,
    router: 'module',
    readme: 'none',
    disableGit: true,
    // Members a class inherits from Error or Node's types belong to their own docs.
    excludeExternals: true,
    // Without git, TypeDoc gives paths relative to the entry points' common folder, ts/src.
    sourceLinkTemplate: `${REPO}/blob/{gitRevision}/ts/src/{path}#L{line}`,
    gitRevision: ref,
    // A Zod schema behind the KeyRingEntry type; the type itself is documented.
    intentionallyNotExported: ['entrySchema'],
    treatWarningsAsErrors: true,
    // Options of typedoc-plugin-markdown, which TypeDoc's own option types do not list.
    ...({
      hidePageHeader: true,
      hideBreadcrumbs: true,
      useCodeBlocks: true,
      parametersFormat: 'table',
      interfacePropertiesFormat: 'table',
      classPropertiesFormat: 'table',
      typeDeclarationFormat: 'table',
    } as object),
  });
  const project = await app.convert();
  if (!project) throw new Error('TypeDoc could not convert the TypeScript package');
  app.validate(project);
  await app.generateOutputs(project);
  if (app.logger.hasErrors() || app.logger.hasWarnings()) {
    throw new Error('TypeDoc reported warnings; every type in a public signature must be exported');
  }
}

/** Runs pdoc through python/scripts/api_reference.py; needs `uv` and the package's extras. */
function pythonMarkdown(root: string, out: string, ref: string): void {
  execFileSync('uv', ['run', '--all-extras', '--frozen', 'python', 'scripts/api_reference.py', out, ref], {
    cwd: join(root, 'python'),
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

/**
 * Links between TypeDoc pages point at its Markdown files; on the site each module is a folder.
 * The module's own heading ("# index") becomes the import path.
 */
export function siteMarkdown(markdown: string, module: ApiModule): string {
  const byFile = new Map(API_MODULES.filter((m) => m.language === module.language).map((m) => [m.file, m]));
  return markdown
    .replace(/^# .*$/m, `# ${module.importPath}`)
    .replace(/\]\(([\w.-]+)\.md(#[^)]*)?\)/g, (whole, file: string, anchor = '') => {
      const target = byFile.get(file);
      if (!target) throw new Error(`API link to an unknown module: ${whole}`);
      return `](${target === module ? '' : `../${target.slug}/`}${anchor})`;
    });
}

export interface ApiPage {
  module: ApiModule;
  /** Rendered body, without the page frame. */
  html: string;
}

/** Generates both references and renders every module page body. `ref` names the source links' git ref. */
export async function apiPages(root: string, ref: string): Promise<ApiPage[]> {
  const work = mkdtempSync(join(tmpdir(), 'countersign-api-'));
  try {
    await typescriptMarkdown(root, join(work, 'typescript'), ref);
    pythonMarkdown(root, join(work, 'python'), ref);
    return API_MODULES.map((module) => {
      const markdown = readFileSync(join(work, module.language, `${module.file}.md`), 'utf8');
      return { module, html: renderMarkdown(siteMarkdown(markdown, module)) };
    });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** The /api/ page body: one table per language, a row per import path. */
export function apiIndex(): string {
  const table = (language: ApiModule['language']) => {
    const rows = API_MODULES.filter((m) => m.language === language)
      .map(
        (m) =>
          `<tr><td><a href="${apiPath(m)}"><code>${escapeHtml(m.importPath)}</code></a></td><td>${escapeHtml(m.summary)}</td></tr>`,
      )
      .join('\n');
    return `<h2 id="${language}">${LANGUAGE_NAME[language]}</h2>
<figure class="block"><figcaption>${LANGUAGE_NAME[language]} modules</figcaption><div class="scroll"><table class="data"><thead><tr><th>Import</th><th>What it holds</th></tr></thead><tbody>
${rows}
</tbody></table></div></figure>`;
  };
  return `<h1 id="api-reference">API reference</h1>
<p>Every public export of both packages, generated from the source on each release: TypeDoc for TypeScript, pdoc for Python. The two packages have the same API; names follow each language's conventions.</p>
${table('typescript')}
${table('python')}`;
}

/** Writes /api/index.html and one index.html per module under `out`. */
export function writeApiPages(
  out: string,
  pages: ApiPage[],
  frame: (page: { title: string; description: string; body: string }) => string,
): void {
  mkdirSync(join(out, 'api'), { recursive: true });
  writeFileSync(
    join(out, 'api', 'index.html'),
    frame({
      title: 'API reference · Countersign',
      description: 'Every public export of the TypeScript and Python packages.',
      body: apiIndex(),
    }),
  );
  for (const { module, html } of pages) {
    const dir = join(out, 'api', module.language, module.slug);
    mkdirSync(dir, { recursive: true });
    const back = `<p class="crumbs"><a href="/api/">API reference</a> · ${LANGUAGE_NAME[module.language]}</p>`;
    writeFileSync(
      join(dir, 'index.html'),
      frame({
        title: `${module.importPath} · Countersign API`,
        description: `API reference for ${module.importPath}: ${module.summary}`,
        body: `${back}\n${html}`,
      }),
    );
  }
}
