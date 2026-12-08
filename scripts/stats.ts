// "By the numbers": measured by scripts, never typed by hand.
//   node scripts/stats.ts collect   measure and write bench/results/stats.json
//   node scripts/stats.ts render    rewrite the README table from the committed JSON
//   node scripts/stats.ts check     fail if the README or the deterministic numbers are stale
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const STATS = join(ROOT, 'bench/results/stats.json');
const README = join(ROOT, 'README.md');
const START = '<!-- NUMBERS:START -->';
const END = '<!-- NUMBERS:END -->';
const HEADLINE = /<!-- HEADLINE:START -->[\s\S]*?<!-- HEADLINE:END -->/;

interface Stats {
  commit: string;
  date: string;
  loc: Record<'tsSource' | 'pySource' | 'tsTests' | 'pyTests' | 'examples', number>;
  tests: Record<'ts' | 'py', { count: number; coveragePct: number; wallSeconds: number }>;
  deps: { ts: string[]; py: string[] };
  build: { npmPackedBytes: number; wheelBytes: number };
}

interface BenchCase {
  p50_us: number;
  p95_us: number;
}
interface Bench {
  language: string;
  runtime: string;
  machine: string;
  commit: string;
  date: string;
  runs: number;
  results: Record<string, { token_bytes: number; sign: BenchCase; verify: BenchCase; round_trip: BenchCase }>;
}

function run(cmd: string, args: string[], cwd = ROOT): string {
  return execFileSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 1 << 26,
  });
}

function codeLines(...paths: string[]): number {
  // Only tracked files, so local build output (.next, next-env.d.ts, dist) never counts.
  const files = run('git', ['ls-files', '--', ...paths])
    .split('\n')
    .filter(Boolean);
  const report = JSON.parse(run('scc', ['--format', 'json', '--no-cocomo', ...files])) as { Code: number }[];
  return report.reduce((sum, lang) => sum + lang.Code, 0);
}

function timed<T>(fn: () => T): [T, number] {
  const start = process.hrtime.bigint();
  const value = fn();
  return [value, Math.round(Number(process.hrtime.bigint() - start) / 1e7) / 100];
}

function tsTests(): Stats['tests']['ts'] {
  const out = join(mkdtempSync(join(tmpdir(), 'stats-')), 'vitest.json');
  const [, wall] = timed(() =>
    run(
      'pnpm',
      ['exec', 'vitest', 'run', '--coverage', '--reporter=json', `--outputFile=${out}`],
      join(ROOT, 'ts'),
    ),
  );
  const report = JSON.parse(readFileSync(out, 'utf8')) as { numTotalTests: number };
  const coverage = JSON.parse(readFileSync(join(ROOT, 'ts/coverage/coverage-summary.json'), 'utf8')) as {
    total: { lines: { pct: number } };
  };
  return { count: report.numTotalTests, coveragePct: coverage.total.lines.pct, wallSeconds: wall };
}

function pyTests(): Stats['tests']['py'] {
  const dir = mkdtempSync(join(tmpdir(), 'stats-'));
  // The suite checks Python against random values the TypeScript package writes first.
  run('pnpm', ['--filter', 'agent-tool-confirm', 'canonical-cases']);
  const [, wall] = timed(() =>
    run(
      'uv',
      [
        'run',
        'pytest',
        '-q',
        '--cov=agent_tool_confirm',
        `--cov-report=json:${dir}/cov.json`,
        `--junitxml=${dir}/junit.xml`,
      ],
      join(ROOT, 'python'),
    ),
  );
  const junit = readFileSync(join(dir, 'junit.xml'), 'utf8');
  const count = Number(/<testsuite [^>]*tests="(\d+)"/.exec(junit)?.[1] ?? Number.NaN);
  const cov = JSON.parse(readFileSync(join(dir, 'cov.json'), 'utf8')) as {
    totals: { percent_covered: number };
  };
  return { count, coveragePct: Math.round(cov.totals.percent_covered * 100) / 100, wallSeconds: wall };
}

function deps(): Stats['deps'] {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'ts/package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
  };
  const py = run(
    'uv',
    [
      'run',
      'python',
      '-c',
      'import tomllib,json;print(json.dumps(tomllib.load(open("pyproject.toml","rb"))["project"]["dependencies"]))',
    ],
    join(ROOT, 'python'),
  );
  return { ts: Object.keys(pkg.dependencies ?? {}), py: JSON.parse(py) as string[] };
}

function build(): Stats['build'] {
  run('pnpm', ['build'], join(ROOT, 'ts'));
  const [packed] = JSON.parse(run('npm', ['pack', '--dry-run', '--json'], join(ROOT, 'ts'))) as {
    size: number;
  }[];
  const dir = mkdtempSync(join(tmpdir(), 'wheel-'));
  run('uv', ['build', '--wheel', '--out-dir', dir], join(ROOT, 'python'));
  const wheel = readdirSync(dir).find((f) => f.endsWith('.whl'));
  if (!packed || !wheel) throw new Error('could not measure package sizes');
  return { npmPackedBytes: packed.size, wheelBytes: statSync(join(dir, wheel)).size };
}

function collect(): Stats {
  return {
    commit: run('git', ['rev-parse', '--short', 'HEAD']).trim(),
    date: new Date().toISOString().slice(0, 10),
    loc: {
      tsSource: codeLines('ts/src'),
      pySource: codeLines('python/src'),
      tsTests: codeLines('ts/test'),
      pyTests: codeLines('python/tests'),
      examples: codeLines('examples'),
    },
    tests: { ts: tsTests(), py: pyTests() },
    deps: deps(),
    build: build(),
  };
}

const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;

function render(stats: Stats, ts: Bench, py: Bench): string {
  const perf = (b: Bench, alg: string, key: 'sign' | 'verify' | 'round_trip') => {
    const r = b.results[alg]?.[key];
    return r ? `${r.p50_us} / ${r.p95_us} µs` : 'n/a';
  };
  const rows = [
    '| What | TypeScript | Python | How it was measured |',
    '|---|---|---|---|',
    `| Library source | ${stats.loc.tsSource} lines | ${stats.loc.pySource} lines | \`scc\` code lines in \`ts/src\`, \`python/src\` |`,
    `| Tests | ${stats.loc.tsTests} lines, ${stats.tests.ts.count} tests | ${stats.loc.pyTests} lines, ${stats.tests.py.count} tests | \`scc\`; Vitest and pytest reports |`,
    `| Example app | ${stats.loc.examples} lines | | NestJS and FastAPI backends and the Next.js card, \`scc\` on \`examples/\` |`,
    `| Line coverage | ${stats.tests.ts.coveragePct}% | ${stats.tests.py.coveragePct}% | V8 coverage; coverage.py |`,
    `| Test suite wall time | ${stats.tests.ts.wallSeconds} s | ${stats.tests.py.wallSeconds} s | whole suite incl. PGlite / SQLite stores |`,
    `| Direct runtime dependencies | ${stats.deps.ts.length} (${stats.deps.ts.join(', ')}) | ${stats.deps.py.length} (${stats.deps.py.map((d) => d.split(/[<>=]/)[0]).join(', ')}) | \`dependencies\` in package.json / pyproject.toml; extras are optional |`,
    `| Package size | ${kb(stats.build.npmPackedBytes)} packed | ${kb(stats.build.wheelBytes)} wheel | \`npm pack --dry-run\`; \`uv build --wheel\` |`,
    `| Token size (HMAC / Ed25519) | ${ts.results['HS256']?.token_bytes} / ${ts.results['EdDSA']?.token_bytes} bytes | ${py.results['HS256']?.token_bytes} / ${py.results['EdDSA']?.token_bytes} bytes | refund call with 4 arguments |`,
    `| Sign, HMAC (p50 / p95) | ${perf(ts, 'HS256', 'sign')} | ${perf(py, 'HS256', 'sign')} | \`preview()\`, ${ts.runs} runs after warm-up |`,
    `| Verify, HMAC (p50 / p95) | ${perf(ts, 'HS256', 'verify')} | ${perf(py, 'HS256', 'verify')} | \`inspect()\`: signature, expiry, schema |`,
    `| Preview + confirm, HMAC (p50 / p95) | ${perf(ts, 'HS256', 'round_trip')} | ${perf(py, 'HS256', 'round_trip')} | with the in-memory spent store |`,
    `| Sign / verify, Ed25519 (p50) | ${ts.results['EdDSA']?.sign.p50_us} / ${ts.results['EdDSA']?.verify.p50_us} µs | ${py.results['EdDSA']?.sign.p50_us} / ${py.results['EdDSA']?.verify.p50_us} µs | node:crypto; \`cryptography\` |`,
  ];
  const footer = `Measured on ${ts.machine}, ${ts.runtime} and ${py.runtime}, commit \`${ts.commit}\`, ${ts.date}. Size and test rows: commit \`${stats.commit}\`, ${stats.date}. Raw samples: [\`bench/results/\`](bench/results/). Regenerate with \`make stats bench\`.`;
  return `${START}\n${rows.join('\n')}\n\n${footer}\n${END}`;
}

function headline(ts: Bench, py: Bench): string {
  const node = ts.results['HS256'];
  const cpython = py.results['HS256'];
  if (!node || !cpython) throw new Error('bench results lack HS256');
  return (
    `<!-- HEADLINE:START -->Signing and then confirming a tool call costs ${node.round_trip.p50_us} µs p50 in Node ` +
    `and ${cpython.round_trip.p50_us} µs in CPython with HMAC-SHA256 and the in-memory store; a token for a ` +
    `four-argument call is ${node.token_bytes} bytes.<!-- HEADLINE:END -->`
  );
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
}

function renderedReadme(): { current: string; expected: string } {
  const current = readFileSync(README, 'utf8');
  const block = render(
    readJson('bench/results/stats.json') as Stats,
    readJson('bench/results/ts.json') as Bench,
    readJson('bench/results/python.json') as Bench,
  );
  const pattern = new RegExp(`${START}[\\s\\S]*?${END}`);
  if (!pattern.test(current) || !HEADLINE.test(current))
    throw new Error('README.md lacks the NUMBERS or HEADLINE markers');
  const line = headline(
    readJson('bench/results/ts.json') as Bench,
    readJson('bench/results/python.json') as Bench,
  );
  return { current, expected: current.replace(pattern, block).replace(HEADLINE, line) };
}

const command = process.argv[2];
if (command === 'collect') {
  writeFileSync(STATS, `${JSON.stringify(collect(), null, 2)}\n`);
  console.log('wrote bench/results/stats.json');
} else if (command === 'render') {
  writeFileSync(README, renderedReadme().expected);
  console.log('updated the README numbers table');
} else if (command === 'check') {
  const { current, expected } = renderedReadme();
  const committed = readJson('bench/results/stats.json') as Stats;
  const fresh = collect();
  const stale: string[] = [];
  if (current !== expected) stale.push('README table does not match bench/results/*.json');
  if (JSON.stringify(fresh.loc) !== JSON.stringify(committed.loc))
    stale.push(`line counts changed: ${JSON.stringify(fresh.loc)}`);
  if (
    fresh.tests.ts.count !== committed.tests.ts.count ||
    fresh.tests.py.count !== committed.tests.py.count
  ) {
    stale.push(`test counts changed: ts ${fresh.tests.ts.count}, py ${fresh.tests.py.count}`);
  }
  if (JSON.stringify(fresh.deps) !== JSON.stringify(committed.deps)) stale.push('dependencies changed');
  if (stale.length > 0) {
    console.error(`"By the numbers" is out of date. Run \`make stats\` and commit.\n- ${stale.join('\n- ')}`);
    process.exit(1);
  }
  console.log('"By the numbers" is up to date');
} else {
  console.error('usage: node scripts/stats.ts collect|render|check');
  process.exit(2);
}
