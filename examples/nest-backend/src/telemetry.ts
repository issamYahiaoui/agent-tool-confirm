/**
 * Preloaded with `node --import ./dist/telemetry.js dist/main.js`, before any application module.
 * Starts the OpenTelemetry SDK only when a collector is configured and reachable: the compose `obs`
 * profile runs one at `lgtm`; without the profile the host does not resolve and nothing is exported.
 */
import { register } from 'node:module';
import { collectorReachable, telemetryConfig } from './telemetry-config.ts';

const config = telemetryConfig(process.env);

if (config && (await collectorReachable(config.endpoint))) {
  register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);
  const { startSdk } = await import('./telemetry-sdk.ts');
  const shutdown = startSdk(config);
  process.once('SIGTERM', () => void shutdown());
  console.log(JSON.stringify({ level: 'info', msg: 'telemetry on', endpoint: config.endpoint }));
} else {
  console.log(JSON.stringify({ level: 'info', msg: 'telemetry off' }));
}
