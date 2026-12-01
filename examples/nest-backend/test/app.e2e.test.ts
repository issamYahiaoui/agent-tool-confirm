import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MemorySpentTokenStore } from 'agent-tool-confirm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.ts';
import { loadConfig } from '../src/config.ts';

type App = Parameters<typeof request>[0];

const config = loadConfig({ COUNTERSIGN_SECRET: 'ZXhhbXBsZS1zZWNyZXQtZm9yLXRoZS1lMmUtdGVzdHMtMDE' });

describe('nest example backend', () => {
  let app: INestApplication;
  let server: App;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register({ config, store: new MemorySpentTokenStore() })],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    server = app.getHttpServer() as App;
  });
  afterAll(async () => app.close());

  it('proposes, confirms once, and executes the signed arguments', async () => {
    const proposal = await request(server).post('/proposals').expect(200);
    const body = proposal.body as {
      token: string;
      call: { name: string; arguments: { customerId: string } };
    };
    expect(body.call).toEqual({
      name: 'refund_payment',
      arguments: { customerId: 'cus_1001', amountCents: 4999 },
    });

    const confirmed = await request(server)
      .post('/approvals/confirm')
      .set('x-countersign-token', body.token)
      .send({ arguments: { customerId: 'cus_1001', amountCents: 99_999 } })
      .expect(200);
    expect(confirmed.body).toMatchObject({ outcome: 'refunded 49.99 EUR to Ada Byron' });

    await request(server).post('/approvals/confirm').set('x-countersign-token', body.token).expect(409);
    const customers = await request(server).get('/customers').expect(200);
    expect((customers.body as { customers: { refundedCents: number }[] }).customers[0]?.refundedCents).toBe(
      4999,
    );
  });

  it('rejects a proposal so it can never execute', async () => {
    const { token } = (await request(server).post('/proposals').expect(200)).body as { token: string };
    await request(server).post('/approvals/reject').set('x-countersign-token', token).expect(200);
    await request(server).post('/approvals/confirm').set('x-countersign-token', token).expect(409);
    const customers = await request(server).get('/customers').expect(200);
    expect((customers.body as { customers: unknown[] }).customers).toHaveLength(4);
  });
});
