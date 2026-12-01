// Smoke-tests the deployed site: node site/smoke.ts <url> <version>. Exits 1 on any failure.
const [url, version] = process.argv.slice(2);
if (!url) {
  console.error('smoke test: no URL (did the deploy print one?)');
  process.exit(1);
}

const checks: [string, (response: Response, body: string) => boolean][] = [
  ['/', (r, body) => r.ok && body.includes('Countersign') && body.includes('Threat model')],
  ['/version.txt', (r, body) => r.ok && (!version || body.trim() === version)],
  ['/media/demo.gif', (r) => r.ok && (r.headers.get('content-type') ?? '').includes('image/gif')],
  ['/media/walkthrough.mp4', (r) => r.ok && (r.headers.get('content-type') ?? '').includes('video/mp4')],
];

let failed = 0;
for (const [path, ok] of checks) {
  const target = new URL(path, url).toString();
  try {
    const response = await fetch(target, { redirect: 'follow' });
    const body = path.endsWith('.gif') || path.endsWith('.mp4') ? '' : await response.text();
    const passed = ok(response, body);
    console.log(`${passed ? 'ok  ' : 'FAIL'} ${response.status} ${target}`);
    if (!passed) failed += 1;
  } catch (error) {
    console.log(`FAIL ${target}: ${String(error)}`);
    failed += 1;
  }
}
process.exit(failed === 0 ? 0 : 1);
