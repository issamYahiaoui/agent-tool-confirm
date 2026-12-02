import 'reflect-metadata';
import { Controller, Get, Inject, Post, type ExecutionContext, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Countersign, type VerifiedCall } from '../src/index.ts';
import { Countersigned, CountersignedCall, CountersignModule } from '../src/nestjs/index.ts';
import { DELETE_CALL, makeCountersign } from './helpers.ts';

type App = Parameters<typeof request>[0];

const executed: VerifiedCall[] = [];

@Controller('tools')
class ToolsController {
  constructor(@Inject(Countersign) private readonly countersign: Countersign) {}

  @Get('preview')
  preview() {
    return this.countersign.preview(DELETE_CALL);
  }

  @Post('delete_customer')
  @Countersigned({ tool: 'delete_customer' })
  execute(@CountersignedCall() verified: VerifiedCall) {
    executed.push(verified);
    return { deleted: verified.call.arguments['customerId'] };
  }

  @Post('reject')
  @Countersigned({ action: 'reject' })
  reject(@CountersignedCall() verified: VerifiedCall) {
    return { rejected: verified.call.name };
  }

  @Post('refund')
  @Countersigned({ tool: 'refund' })
  refund() {
    return { refunded: true };
  }
}

describe('NestJS guard with an audience resolver', () => {
  let app: INestApplication;
  let server: App;
  const { countersign } = makeCountersign();
  const audience = (context: ExecutionContext): string | undefined => {
    const header = context.switchToHttp().getRequest<{ headers: Record<string, unknown> }>().headers[
      'x-user'
    ];
    return typeof header === 'string' ? header : undefined;
  };

  @Controller('bound')
  class BoundController {
    @Post('delete_customer')
    @Countersigned({ tool: 'delete_customer' })
    execute(@CountersignedCall() verified: VerifiedCall) {
      return { deleted: verified.call.arguments['customerId'], by: verified.audience };
    }
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CountersignModule.forRoot({ countersign, audience })],
      controllers: [BoundController],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    server = app.getHttpServer() as App;
  });
  afterAll(async () => app.close());

  it('confirms only for the approver the token is bound to', async () => {
    const { token } = countersign.preview(DELETE_CALL, { audience: 'alice' });
    const anonymous = await request(server).post('/bound/delete_customer').set('x-countersign-token', token);
    expect(anonymous.status).toBe(403);
    expect(anonymous.body).toMatchObject({ error: 'wrong_audience' });

    const mallory = await request(server)
      .post('/bound/delete_customer')
      .set('x-countersign-token', token)
      .set('x-user', 'mallory');
    expect(mallory.status).toBe(403);
    expect(mallory.body).toMatchObject({ error: 'wrong_audience' });

    const alice = await request(server)
      .post('/bound/delete_customer')
      .set('x-countersign-token', token)
      .set('x-user', 'alice');
    expect(alice.status).toBe(201);
    expect(alice.body).toEqual({ deleted: 'cus_42', by: 'alice' });
  });

  it('still confirms unbound tokens', async () => {
    const { token } = countersign.preview(DELETE_CALL);
    const response = await request(server)
      .post('/bound/delete_customer')
      .set('x-countersign-token', token)
      .set('x-user', 'anyone');
    expect(response.status).toBe(201);
  });
});

describe('NestJS guard', () => {
  let app: INestApplication;
  let server: App;
  const { countersign, clock } = makeCountersign();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CountersignModule.forRoot({ countersign })],
      controllers: [ToolsController],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    server = app.getHttpServer() as App;
  });
  afterAll(async () => app.close());

  const preview = async (): Promise<string> =>
    ((await request(server).get('/tools/preview')).body as { token: string }).token;

  it('executes the signed call once and ignores the request body', async () => {
    const token = await preview();
    const first = await request(server)
      .post('/tools/delete_customer')
      .set('x-countersign-token', token)
      .send({ customerId: 'cus_attacker' });
    expect(first.status).toBe(201);
    expect(first.body).toEqual({ deleted: 'cus_42' });
    expect(executed.at(-1)?.call).toEqual(DELETE_CALL);

    const replay = await request(server).post('/tools/delete_customer').set('x-countersign-token', token);
    expect(replay.status).toBe(409);
    expect(replay.body).toMatchObject({ error: 'spent' });
  });

  it('answers 401 without a token and 401 for a forged one', async () => {
    const missing = await request(server).post('/tools/delete_customer');
    expect(missing.status).toBe(401);
    expect(missing.body).toMatchObject({ error: 'missing_token' });

    const token = await preview();
    const forged = `${token.slice(0, -2)}${token.endsWith('AA') ? 'BB' : 'AA'}`;
    const bad = await request(server).post('/tools/delete_customer').set('x-countersign-token', forged);
    expect(bad.status).toBe(401);
    expect(bad.body).toMatchObject({ error: 'bad_signature' });
  });

  it('answers 403 when the token covers another tool, and leaves it unspent', async () => {
    const token = await preview();
    const wrong = await request(server).post('/tools/refund').set('x-countersign-token', token);
    expect(wrong.status).toBe(403);
    const right = await request(server).post('/tools/delete_customer').set('x-countersign-token', token);
    expect(right.status).toBe(201);
  });

  it('answers 410 for an expired token', async () => {
    const token = await preview();
    clock.advance(301);
    const expired = await request(server).post('/tools/delete_customer').set('x-countersign-token', token);
    expect(expired.status).toBe(410);
    clock.advance(-301);
  });

  it('rejects a token so it cannot be confirmed later', async () => {
    const token = await preview();
    const rejected = await request(server).post('/tools/reject').set('x-countersign-token', token);
    expect(rejected.body).toEqual({ rejected: 'delete_customer' });
    const later = await request(server).post('/tools/delete_customer').set('x-countersign-token', token);
    expect(later.status).toBe(409);
  });
});
