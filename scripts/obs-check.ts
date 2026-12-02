// Checks the `obs` profile end to end (BACKLOG: observability for the example backends).
// Run after `docker compose --profile obs up --wait` and the e2e suite:
//   node scripts/obs-check.ts
// Every Prometheus query of ops/grafana/countersign.json must return data, confirms and refusals
// must be counted by code for both backends, and Tempo must hold execute_tool spans from both.
import { readFileSync } from 'node:fs';
import { z } from 'zod';

const PROMETHEUS = process.env['PROMETHEUS_URL'] ?? 'http://localhost:9090';
const TEMPO = process.env['TEMPO_URL'] ?? 'http://localhost:3200';
const BACKENDS = ['countersign-nest-backend', 'countersign-fastapi-backend'];
const DEADLINE = Date.now() + 120_000;

const dashboard = z
  .object({
    panels: z.array(
      z.object({
        title: z.string(),
        datasource: z.object({ type: z.string() }).optional(),
        targets: z.array(z.object({ expr: z.string().optional() })).optional(),
      }),
    ),
  })
  .parse(JSON.parse(readFileSync(new URL('../ops/grafana/countersign.json', import.meta.url), 'utf8')));

const promResult = z.object({
  status: z.literal('success'),
  data: z.object({ result: z.array(z.object({ metric: z.record(z.string(), z.string()) })) }),
});

const tempoSearch = z.object({
  traces: z.array(z.object({ rootServiceName: z.string().optional() })).default([]),
});

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} from ${url}`);
  return response.json();
}

async function query(expr: string): Promise<Record<string, string>[]> {
  const url = `${PROMETHEUS}/api/v1/query?query=${encodeURIComponent(expr.replaceAll('$__rate_interval', '1m'))}`;
  return promResult.parse(await getJson(url)).data.result.map((r) => r.metric);
}

/** Retries `check` until it returns true or the deadline passes; exporters push every few seconds. */
async function eventually(what: string, check: () => Promise<boolean>): Promise<void> {
  for (;;) {
    try {
      if (await check()) {
        console.log(`ok  ${what}`);
        return;
      }
    } catch (error) {
      if (Date.now() > DEADLINE) throw error;
    }
    if (Date.now() > DEADLINE) throw new Error(`timed out: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
}

for (const panel of dashboard.panels) {
  for (const { expr } of panel.targets ?? []) {
    if (panel.datasource?.type === 'prometheus' && expr) {
      await eventually(`panel "${panel.title}" has data`, async () => (await query(expr)).length > 0);
    }
  }
}

const decisions = 'sum by (service_name, countersign_outcome) (countersign_decisions_total)';
for (const backend of BACKENDS) {
  for (const outcome of ['accepted', 'spent']) {
    await eventually(`${backend} counts ${outcome}`, async () =>
      (await query(decisions)).some(
        (m) => m['service_name'] === backend && m['countersign_outcome'] === outcome,
      ),
    );
  }
}

const traceql = encodeURIComponent('{ name =~ "execute_tool.*" }');
await eventually('Tempo holds execute_tool spans from both backends', async () => {
  const { traces } = tempoSearch.parse(await getJson(`${TEMPO}/api/search?q=${traceql}&limit=50`));
  const services = new Set(traces.map((t) => t.rootServiceName));
  return BACKENDS.every((b) => services.has(b));
});
