import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MemorySpentTokenStore } from 'agent-tool-confirm';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.ts';
import { loadConfig } from '../src/config.ts';

type App = Parameters<typeof request>[0];

const FIXTURE = readFileSync(new URL('../../fixtures/chat-completion-refund.json', import.meta.url), 'utf8');
const SECRET = 'ZXhhbXBsZS1zZWNyZXQtZm9yLXRoZS1lMmUtdGVzdHMtMDE';
const MODEL_ENV = {
  COUNTERSIGN_SECRET: SECRET,
  AGENT_MODE: 'openai',
  AGENT_BASE_URL: 'http://model.test/v1',
  AGENT_MODEL: 'gpt-4.1-mini',
  AGENT_MAX_REQUESTS_PER_MINUTE: '2',
};

describe('example backend with a model agent', () => {
  let app: INestApplication | undefined;
  afterEach(async () => app?.close());

  async function start(fetch: typeof globalThis.fetch): Promise<App> {
    const config = loadConfig(MODEL_ENV);
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register({ config, store: new MemorySpentTokenStore(), fetch })],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    return app.getHttpServer() as App;
  }

  it('signs the call the model proposed, executes it once, then rate limits the model', async () => {
    const server = await start(() => Promise.resolve(new Response(FIXTURE, { status: 200 })));
    const proposal = await request(server).post('/proposals').expect(200);
    const { token, call } = proposal.body as { token: string; call: unknown };
    expect(call).toEqual({
      name: 'refund_payment',
      arguments: { customerId: 'cus_1002', amountCents: 1500 },
    });

    const confirmed = await request(server)
      .post('/approvals/confirm')
      .set('x-countersign-token', token)
      .expect(200);
    expect(confirmed.body).toMatchObject({ outcome: 'refunded 15.00 EUR to Alan Turing' });

    await request(server).post('/proposals').expect(200);
    const limited = await request(server).post('/proposals').expect(429);
    expect(limited.body).toMatchObject({ error: 'rate_limited' });
  });

  it('answers 502 agent_failed when the provider fails, and signs nothing', async () => {
    const server = await start(() => Promise.resolve(new Response('{}', { status: 503 })));
    const failed = await request(server).post('/proposals').expect(502);
    expect(failed.body).toEqual({ error: 'agent_failed', message: 'the model provider answered HTTP 503' });
  });
});

describe('agent configuration', () => {
  it('uses the scripted agent unless a model is configured', () => {
    expect(loadConfig({ COUNTERSIGN_SECRET: SECRET }).AGENT_MODE).toBe('scripted');
  });

  it('refuses a model mode without a base URL and a model', () => {
    expect(() => loadConfig({ COUNTERSIGN_SECRET: SECRET, AGENT_MODE: 'openai' })).toThrow(
      'AGENT_MODE=openai needs AGENT_BASE_URL and AGENT_MODEL',
    );
  });

  it('treats empty variables, as compose passes them, as unset', () => {
    const config = loadConfig({
      COUNTERSIGN_SECRET: SECRET,
      AGENT_BASE_URL: '',
      AGENT_API_KEY: '',
      AGENT_MODEL: '',
    });
    expect(config).toMatchObject({
      AGENT_MODE: 'scripted',
      AGENT_BASE_URL: undefined,
      AGENT_API_KEY: undefined,
    });
  });

  it('refuses a base URL that is not HTTP', () => {
    expect(() => loadConfig({ ...MODEL_ENV, AGENT_BASE_URL: 'file:///etc/passwd' })).toThrow(
      'invalid environment',
    );
  });
});
