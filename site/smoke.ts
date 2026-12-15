// Smoke-tests the deployed site: node site/smoke.ts <url> <version>. Exits 1 on any failure.
// The deploy job then drives the live playground with the Playwright suite (SITE_URL=<url>).
const [url, version] = process.argv.slice(2);
if (!url) {
  console.error('smoke test: no URL (did the deploy print one?)');
  process.exit(1);
}

const checks: [string, (response: Response, body: string) => boolean][] = [
  [
    '/',
    (r, body) =>
      r.ok &&
      body.includes('Countersign') &&
      body.includes('Threat model') &&
      body.includes('<figure class="block">') &&
      body.includes('<button class="theme" type="button" aria-label="Light theme"></button>'),
  ],
  ['/ink.css', (r, body) => r.ok && body.includes('--ink:')],
  ['/ink.js', (r, body) => r.ok && body.includes('window.ink')],
  ['/theme.js', (r, body) => r.ok && body.includes('theme')],
  ['/countersign.css', (r, body) => r.ok && body.includes('.icon::before')],
  ['/fonts/dm-sans-400.woff2', (r) => r.ok && (r.headers.get('content-type') ?? '').includes('font/woff2')],
  ['/no-such-page', (r, body) => r.status === 404 && body.includes('Not found')],
  ['/version.txt', (r, body) => r.ok && (!version || body.trim() === version)],
  ['/media/demo.gif', (r) => r.ok && (r.headers.get('content-type') ?? '').includes('image/gif')],
  ['/media/walkthrough.mp4', (r) => r.ok && (r.headers.get('content-type') ?? '').includes('video/mp4')],
  [
    '/playground/',
    (r, body) =>
      r.ok &&
      body.includes('Countersign playground') &&
      (!version || body.includes(`v<span id="version">${version}</span>`)) &&
      (r.headers.get('content-security-policy') ?? '').includes("connect-src 'none'"),
  ],
  // The API reference: one page per language, generated from the released source.
  ['/api/', (r, body) => r.ok && body.includes('href="/api/typescript/agent-tool-confirm/"')],
  [
    '/api/typescript/agent-tool-confirm/',
    (r, body) =>
      r.ok &&
      body.includes('<h3 id="countersign">Countersign</h3>') &&
      (!version || body.includes(`/blob/v${version}/ts/src/`)),
  ],
  [
    '/api/python/agent_tool_confirm/',
    (r, body) =>
      r.ok &&
      body.includes('class Countersign(CountersignCore)') &&
      (!version || body.includes(`/blob/v${version}/python/src/`)),
  ],
  [
    '/playground/playground.js',
    (r, body) =>
      r.ok && (r.headers.get('content-type') ?? '').includes('javascript') && body.includes('ctsg1'),
  ],
];

// A Worker's first deploy can take a few minutes before its workers.dev route answers, so each
// round re-runs every check and only the last round decides. Override with SMOKE_ATTEMPTS.
const attempts = Number(process.env['SMOKE_ATTEMPTS'] ?? 12);
const pauseMs = 15_000;

async function runChecks(): Promise<number> {
  let failed = 0;
  for (const [path, ok] of checks) {
    const target = new URL(path, url).toString();
    try {
      const response = await fetch(target, { redirect: 'follow' });
      const body = /\.(gif|mp4|woff2)$/.test(path) ? '' : await response.text();
      const passed = ok(response, body);
      console.log(`${passed ? 'ok  ' : 'FAIL'} ${response.status} ${target}`);
      if (!passed) failed += 1;
    } catch (error) {
      console.log(`FAIL ${target}: ${String(error)}`);
      failed += 1;
    }
  }
  return failed;
}

for (let attempt = 1; attempt <= attempts; attempt += 1) {
  const failed = await runChecks();
  if (failed === 0) process.exit(0);
  if (attempt < attempts) {
    console.log(
      `${failed} check(s) failed, attempt ${attempt} of ${attempts}; retrying in ${pauseMs / 1000} s`,
    );
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
  }
}
process.exit(1);
