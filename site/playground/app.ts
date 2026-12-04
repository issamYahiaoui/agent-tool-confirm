// The playground page: wires the form, the token, the approval card and the attacks to a
// PlaygroundSession. All text from the visitor goes into the DOM as text, never as HTML.
import type { ToolCall, VerifiedCall } from 'agent-tool-confirm/web';
import { PRESETS, type Preset } from './presets.ts';
import {
  EXPLANATIONS,
  PlaygroundSession,
  decodePayload,
  isPreview,
  tamper,
  type Outcome,
} from './session.ts';

/** The part of the shared ink.js this page uses: it draws a value as a folding JSON tree. */
declare global {
  interface Window {
    ink?: { json(node: Element, value: unknown): void };
  }
}

const session = new PlaygroundSession({ secret: crypto.getRandomValues(new Uint8Array(32)) });
let lastSigned: { token: string; call: ToolCall; ttl: number } | undefined;

function el(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`missing #${id}`);
  return found;
}

function field(id: string): HTMLInputElement | HTMLTextAreaElement {
  const found = el(id);
  if (found instanceof HTMLInputElement || found instanceof HTMLTextAreaElement) return found;
  throw new Error(`#${id} is not a form field`);
}

const ui = {
  presets: el('presets'),
  tool: field('tool'),
  args: field('args'),
  ttl: field('ttl'),
  audience: field('audience'),
  previewError: el('preview-error'),
  token: field('token'),
  tokenMeta: el('token-meta'),
  payload: el('payload'),
  card: el('card'),
  approver: field('approver'),
  log: el('log'),
};

// ---- 1. propose and sign ----

function choosePreset(preset: Preset): void {
  ui.tool.value = preset.call.name;
  ui.args.value = JSON.stringify(preset.call.arguments, null, 2);
  for (const button of ui.presets.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset['preset'] === preset.id));
  }
}

function readCall(): ToolCall | string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(ui.args.value);
  } catch (error) {
    return `Arguments are not valid JSON: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return 'Arguments must be a JSON object, for example {"customerId": "cus_42"}.';
  }
  return { name: ui.tool.value.trim(), arguments: parsed as ToolCall['arguments'] };
}

async function sign(): Promise<void> {
  ui.previewError.hidden = true;
  const call = readCall();
  const ttl = Number(ui.ttl.value);
  const problem =
    typeof call === 'string'
      ? call
      : Number.isInteger(ttl) && ttl >= 1 && ttl <= 86_400
        ? undefined
        : 'Expiry must be a whole number of seconds between 1 and 86400.';
  if (problem !== undefined || typeof call === 'string') {
    showPreviewError(problem ?? 'Invalid input.');
    return;
  }
  const audience = ui.audience.value.trim();
  const result = await session.preview(call, audience ? { ttlSeconds: ttl, audience } : { ttlSeconds: ttl });
  if (!isPreview(result)) {
    showPreviewError(result.ok ? 'Unexpected result.' : `${result.code}: ${result.message}`);
    return;
  }
  lastSigned = { token: result.token, call: result.call, ttl };
  ui.token.value = result.token;
  ui.approver.value = audience;
  addEntry('info', `Signed ${result.call.name}`, [
    `Token ${shortJti(result.jti)}, valid for ${ttl} s${audience ? `, only for ${audience}` : ''}. Waiting for the human.`,
  ]);
  await renderToken();
}

function showPreviewError(message: string): void {
  ui.previewError.textContent = message;
  ui.previewError.hidden = false;
}

// ---- 2. the token and 3. the card ----

let shownValid: boolean | undefined;
// Verifying is asynchronous: a render that finishes after a newer one has started is dropped.
let renderGeneration = 0;

/** Once a second: refresh the countdown, and redraw the card only when validity changes. */
async function tick(): Promise<void> {
  const generation = renderGeneration;
  const token = ui.token.value.trim();
  const outcome = token ? await session.inspect(token) : undefined;
  if (generation !== renderGeneration) return;
  if (outcome?.ok !== shownValid) await renderToken();
  else if (outcome?.ok) ui.tokenMeta.textContent = metaFor(token, outcome.verified);
}

function metaFor(token: string, verified: VerifiedCall): string {
  const left = Math.max(0, Math.round(verified.expiresAt - session.now()));
  return `${token.length} bytes · signature valid · expires in ${left} s`;
}

/** The decoded payload as a JSON tree, or the reason it cannot be read. */
function renderPayload(token: string): void {
  const decoded = token ? decodePayload(token) : { ok: false as const, message: 'No token.' };
  const pre = document.createElement('pre');
  if (decoded.ok) {
    pre.className = 'json';
    pre.textContent = JSON.stringify(decoded.payload, null, 2);
    ui.payload.replaceChildren(pre);
    window.ink?.json(pre, decoded.payload);
  } else {
    pre.className = 'out';
    pre.textContent = decoded.message;
    ui.payload.replaceChildren(pre);
  }
}

async function renderToken(): Promise<void> {
  const generation = (renderGeneration += 1);
  const token = ui.token.value.trim();
  const outcome = token ? await session.inspect(token) : undefined;
  if (generation !== renderGeneration) return;
  renderPayload(token);
  shownValid = outcome?.ok;
  ui.card.replaceChildren();
  if (!outcome) {
    ui.tokenMeta.textContent = 'Sign a preview to get a token.';
    ui.card.append(paragraph('No token to approve.'));
    return;
  }
  if (outcome.ok) {
    ui.tokenMeta.textContent = metaFor(token, outcome.verified);
    ui.card.append(cardFor(outcome.verified));
  } else {
    ui.tokenMeta.textContent = `${token.length} bytes · ${outcome.code}`;
    ui.card.append(paragraph(`This token would be refused: ${outcome.code}. ${EXPLANATIONS[outcome.code]}`));
  }
}

function cardFor(verified: VerifiedCall): HTMLElement {
  const list = document.createElement('dl');
  const rows: [string, string][] = [
    ['Tool', verified.call.name],
    ...Object.entries(verified.call.arguments).map(([key, value]): [string, string] => [
      key,
      JSON.stringify(value),
    ]),
    ['Approver', verified.audience ?? 'anyone'],
  ];
  for (const [term, value] of rows) {
    const dt = document.createElement('dt');
    dt.textContent = term;
    const dd = document.createElement('dd');
    dd.textContent = value;
    list.append(dt, dd);
  }
  return list;
}

async function decide(kind: 'approve' | 'reject'): Promise<void> {
  const token = ui.token.value.trim();
  const approver = ui.approver.value.trim() || undefined;
  const outcome =
    kind === 'approve' ? await session.confirm(token, approver) : await session.reject(token, approver);
  report(kind === 'approve' ? 'Approve' : 'Reject', outcome, kind === 'approve');
  await renderToken();
}

// ---- 4. attacks ----

async function attack(kind: 'tamper' | 'replay' | 'expire' | 'forge'): Promise<void> {
  if (!lastSigned) {
    addEntry('refused', 'Nothing to attack yet', ['Sign a preview first.']);
    return;
  }
  const approver = ui.approver.value.trim() || undefined;
  switch (kind) {
    case 'tamper': {
      const changed = tamper(lastSigned.token);
      report(
        `Changed the arguments (${changed.change}), kept the signature`,
        await session.confirm(changed.token, approver),
        true,
      );
      break;
    }
    case 'replay': {
      const first = await session.confirm(lastSigned.token, approver);
      if (first.ok) report('Approve', first, true);
      report('Sent the same token again', await session.confirm(lastSigned.token, approver), true);
      break;
    }
    case 'expire': {
      const verified = await session.inspect(lastSigned.token);
      const left = verified.ok ? Math.ceil(verified.verified.expiresAt - session.now()) : 0;
      session.fastForward(Math.max(left, 0) + 1);
      report(
        `Moved the clock ${Math.max(left, 0) + 1} s forward, past the expiry`,
        await session.confirm(lastSigned.token, approver),
        true,
      );
      break;
    }
    case 'forge': {
      const forged = await session.forge(lastSigned.call, lastSigned.ttl);
      report(
        `Signed the same call with another key under id ${session.kid}`,
        await session.confirm(forged, approver),
        true,
      );
      break;
    }
  }
  await renderToken();
}

// ---- the log ----

function report(action: string, outcome: Outcome, executes: boolean): void {
  if (outcome.ok) {
    const { call } = outcome.verified;
    addEntry('ok', `${action}: accepted`, [
      executes
        ? `Executed ${call.name} with ${JSON.stringify(call.arguments)} (simulated), using the arguments stored in the token.`
        : `Rejected. The token is spent and can never be confirmed.`,
    ]);
    return;
  }
  addEntry(
    'refused',
    `${action}: refused`,
    [`${outcome.code}: ${EXPLANATIONS[outcome.code]}`, outcome.message],
    outcome.code,
  );
}

/** The shape beside each log title: filled disc, diamond, or ring. The words say the same. */
const STATE = { ok: 'state ok', refused: 'state fail', info: 'state' } as const;

function addEntry(kind: 'ok' | 'refused' | 'info', title: string, lines: string[], code?: string): void {
  const item = document.createElement('li');
  item.className = kind;
  if (code) item.dataset['code'] = code;
  const heading = document.createElement('strong');
  heading.className = STATE[kind];
  heading.textContent = title;
  item.append(heading, ...lines.map(paragraph));
  ui.log.prepend(item);
}

function paragraph(text: string): HTMLParagraphElement {
  const p = document.createElement('p');
  p.textContent = text;
  return p;
}

function shortJti(jti: string): string {
  return `${jti.slice(0, 8)}…`;
}

// ---- start ----

for (const preset of PRESETS) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chip';
  button.textContent = preset.label;
  button.dataset['preset'] = preset.id;
  button.addEventListener('click', () => {
    choosePreset(preset);
    void sign();
  });
  ui.presets.append(button);
}
el('preview').addEventListener('click', () => void sign());
ui.token.addEventListener('input', () => void renderToken());
el('approve').addEventListener('click', () => void decide('approve'));
el('reject').addEventListener('click', () => void decide('reject'));
for (const kind of ['tamper', 'replay', 'expire', 'forge'] as const) {
  el(kind).addEventListener('click', () => void attack(kind));
}
el('clear').addEventListener('click', () => ui.log.replaceChildren());
setInterval(() => void tick(), 1000);

const first = PRESETS[0];
if (first) choosePreset(first);
await sign();
document.body.dataset['ready'] = 'true';
