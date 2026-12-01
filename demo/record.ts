// Records the README demo and the walkthrough video from a running stack (`docker compose up`).
//   node demo/record.ts            -> assets/demo.gif, assets/demo.mp4, assets/demo.png, docs/walkthrough.mp4
// Env: WEB_URL (default http://localhost:3000), CHROMIUM_PATH (optional preinstalled browser).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, renameSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';

const ROOT = new URL('..', import.meta.url).pathname;
const WEB_URL = process.env['WEB_URL'] ?? 'http://localhost:3000';
const SIZE = { width: 1100, height: 720 };

/** Caption bar at the bottom of the page; survives navigations. */
const CAPTION_SCRIPT = `
  window.__caption = (text) => {
    let bar = document.getElementById('__caption');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = '__caption';
      bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;padding:18px 32px;background:rgba(24,24,27,.92);color:#fff;font:500 20px/1.4 ui-sans-serif,system-ui,sans-serif;text-align:center;z-index:9999';
      document.body.appendChild(bar);
      document.body.style.paddingBottom = '90px';
    }
    bar.textContent = text;
    bar.style.display = text ? 'block' : 'none';
  };
`;

async function caption(page: Page, text: string, holdMs: number): Promise<void> {
  await page.evaluate((t) => (window as unknown as { __caption: (s: string) => void }).__caption(t), text);
  await page.waitForTimeout(holdMs);
}

async function ready(page: Page, backend: 'nestjs' | 'fastapi'): Promise<void> {
  await page.goto(`${WEB_URL}/?backend=${backend}`);
  await page.locator('[data-ready="true"]').waitFor();
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await page.getByText('No pending tool call').waitFor();
}

async function shortDemo(page: Page): Promise<void> {
  await ready(page, 'nestjs');
  await page.waitForTimeout(800);
  await page.getByTestId('ask-agent').click();
  await page.getByTestId('approval-card').waitFor();
  await page.waitForTimeout(2200);
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByText('approved and executed').waitFor();
  await page.waitForTimeout(1800);
  await page.getByTestId('replay').click();
  await page.getByText('409 spent').waitFor();
  await page.waitForTimeout(2500);
}

async function walkthrough(page: Page): Promise<void> {
  await ready(page, 'nestjs');
  await caption(page, 'Countersign: human approval for destructive agent tool calls.', 4500);
  await caption(
    page,
    'An agent wants to act on customers. Destructive tools need a human to approve each call.',
    5000,
  );
  await page.getByTestId('ask-agent').click();
  await page.getByTestId('approval-card').waitFor();
  await caption(page, 'The backend signs the exact tool name and arguments into a short-lived token.', 5500);
  await caption(page, 'The card shows what the token covers. The model cannot change it afterwards.', 5500);
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByText('approved and executed').waitFor();
  await caption(
    page,
    'Approve: the server verifies the signature and expiry, spends the token, and runs the signed call.',
    6500,
  );
  await caption(page, 'The refund came from the token, not from anything resent with the request.', 5000);
  await page.getByTestId('replay').click();
  await page.getByText('409 spent').waitFor();
  await caption(page, 'Send the same token again: 409. Each token executes at most once.', 5500);
  await page.getByTestId('ask-agent').click();
  await page.getByTestId('decision').getByText('needs approval').waitFor();
  await caption(page, 'Next proposal: delete a customer. This time, reject it.', 4500);
  await page.getByRole('button', { name: 'Reject' }).click();
  await page.getByTestId('decision').getByText('rejected').waitFor();
  await caption(page, 'Reject also spends the token, so it can never be confirmed later.', 5000);
  await page.getByTestId('replay').click();
  await page.waitForTimeout(600);
  await caption(page, 'Confirming the rejected token fails with 409. The customer is still there.', 5000);
  await page.getByTestId('backend-fastapi').click();
  await page.locator('[data-ready="true"]').waitFor();
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await caption(page, 'The FastAPI backend uses the Python package: same API, byte-identical tokens.', 5500);
  await page.getByTestId('ask-agent').click();
  await page.getByTestId('approval-card').waitFor();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByText('approved and executed').waitFor();
  await caption(
    page,
    'Both backends share one Postgres table of spent tokens, so a replay fails on either.',
    6000,
  );
  await caption(
    page,
    'Countersign stops argument swaps, replays and expired approvals. It does not decide who may approve.',
    6500,
  );
  await caption(
    page,
    'Libraries for TypeScript and Python, a NestJS guard and a FastAPI dependency. MIT licensed.',
    5000,
  );
}

async function record(name: string, script: (page: Page) => Promise<void>): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), `demo-${name}-`));
  const executablePath = process.env['CHROMIUM_PATH'];
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir, size: SIZE } });
  await context.addInitScript(CAPTION_SCRIPT);
  const page = await context.newPage();
  await script(page);
  await context.close();
  await browser.close();
  const [video] = readdirSync(dir).filter((f) => f.endsWith('.webm'));
  if (!video) throw new Error(`no video recorded for ${name}`);
  return join(dir, video);
}

function ffmpeg(args: string[]): void {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });
}

const shortVideo = await record('short', shortDemo);
const assets = join(ROOT, 'assets');
ffmpeg([
  '-i',
  shortVideo,
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-movflags',
  '+faststart',
  '-crf',
  '28',
  join(assets, 'demo.mp4'),
]);
ffmpeg([
  '-i',
  shortVideo,
  '-vf',
  'fps=10,scale=880:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer',
  join(assets, 'demo.gif'),
]);
ffmpeg(['-sseof', '-1.5', '-i', shortVideo, '-frames:v', '1', '-update', '1', join(assets, 'demo.png')]);

const longVideo = await record('walkthrough', walkthrough);
const out = join(ROOT, 'docs', 'walkthrough.mp4');
ffmpeg([
  '-i',
  longVideo,
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-movflags',
  '+faststart',
  '-crf',
  '30',
  `${out}.tmp.mp4`,
]);
renameSync(`${out}.tmp.mp4`, out);

for (const file of ['assets/demo.gif', 'assets/demo.mp4', 'assets/demo.png', 'docs/walkthrough.mp4']) {
  console.log(`${file}: ${(statSync(join(ROOT, file)).size / 1024 / 1024).toFixed(2)} MB`);
}
