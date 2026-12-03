import 'reflect-metadata';
import type { Client } from '@modelcontextprotocol/client';
import { Injectable, Module, type INestApplication } from '@nestjs/common';
import { McpModule, Tool, type McpContext } from '@nestjs/mcp';
import { connectMcpClient } from '@nestjs/mcp/testing';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { APPROVAL_META_KEY, CountersignMcpModule, CountersignedTool } from '../src/mcp/index.ts';
import { makeCountersign } from './helpers.ts';

const deleted: string[] = [];

const deleteInput = z.object({ customerId: z.string(), hard: z.boolean().default(false) });

@Injectable()
class CustomerTools {
  @CountersignedTool({ description: 'Delete a customer', inputSchema: deleteInput })
  delete_customer({ customerId }: z.infer<typeof deleteInput>) {
    deleted.push(customerId);
    return { deleted: customerId };
  }

  @Tool({ description: 'Look a customer up', inputSchema: z.object({ customerId: z.string() }) })
  get_customer({ customerId }: { customerId: string }) {
    return { customerId };
  }
}

interface ToolResult {
  isError?: boolean;
  content: { type: string; text?: string }[];
  structuredContent?: Record<string, unknown>;
}

function pendingToken(result: ToolResult): string {
  expect(result.isError).toBeFalsy();
  expect(result.structuredContent?.['status']).toBe('pending_approval');
  return result.structuredContent?.['token'] as string;
}

async function start(audience?: (context: McpContext) => string | undefined) {
  const { countersign, clock } = makeCountersign();
  @Module({
    imports: [
      McpModule.forRoot({ name: 'customers', version: '0.0.0' }),
      CountersignMcpModule.forRoot({ countersign, ...(audience ? { audience } : {}) }),
    ],
    providers: [CustomerTools],
  })
  class AppModule {}
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = await moduleRef.createNestApplication().init();
  return { app, countersign, clock };
}

describe('MCP wrapper', () => {
  let app: INestApplication;
  let client: Client;
  let clock: ReturnType<typeof makeCountersign>['clock'];
  let countersign: ReturnType<typeof makeCountersign>['countersign'];

  beforeAll(async () => {
    ({ app, clock, countersign } = await start());
    client = await connectMcpClient(app);
  });
  afterAll(async () => {
    await client.close();
    await app.close();
  });
  beforeEach(() => {
    deleted.length = 0;
  });

  const call = (name: string, args: Record<string, unknown>) =>
    client.callTool({ name, arguments: args }) as Promise<ToolResult>;

  it('lists the wrapped tool as destructive, with the confirm tool beside it', async () => {
    const { tools } = await client.listTools();
    const wrapped = tools.find((tool) => tool.name === 'delete_customer');
    expect(wrapped?.annotations?.destructiveHint).toBe(true);
    expect(wrapped?._meta?.[APPROVAL_META_KEY]).toEqual({ approval: 'required', confirmTool: 'confirm' });
    expect(tools.map((tool) => tool.name).sort()).toEqual(['confirm', 'delete_customer', 'get_customer']);
  });

  it('never executes the wrapped tool on a direct call: it returns a preview token', async () => {
    const result = await call('delete_customer', { customerId: 'cus_42' });
    const token = pendingToken(result);
    expect(deleted).toEqual([]);
    expect(result.structuredContent?.['call']).toEqual({
      name: 'delete_customer',
      arguments: { customerId: 'cus_42', hard: false },
    });
    expect(countersign.inspect(token).call.arguments).toEqual({ customerId: 'cus_42', hard: false });
  });

  it('executes the signed call once on confirm, and refuses a replayed confirm', async () => {
    const token = pendingToken(await call('delete_customer', { customerId: 'cus_7', hard: true }));
    const confirmed = await call('confirm', { token });
    expect(confirmed.isError).toBeFalsy();
    expect(JSON.parse(confirmed.content[0]?.text ?? '')).toEqual({ deleted: 'cus_7' });
    expect(deleted).toEqual(['cus_7']);

    const replayed = await call('confirm', { token });
    expect(replayed.isError).toBe(true);
    expect(replayed.structuredContent?.['code']).toBe('spent');
    expect(deleted).toEqual(['cus_7']);
  });

  it('refuses a token whose arguments were altered', async () => {
    const token = pendingToken(await call('delete_customer', { customerId: 'cus_1' }));
    const [head, payload, signature] = token.split('.');
    const decoded = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString()) as {
      call: { arguments: { customerId: string } };
    };
    decoded.call.arguments.customerId = 'cus_everyone';
    const forged = [head, Buffer.from(JSON.stringify(decoded)).toString('base64url'), signature].join('.');
    const result = await call('confirm', { token: forged });
    expect(result.structuredContent?.['code']).toBe('bad_signature');
    expect(deleted).toEqual([]);
  });

  it('refuses an expired token', async () => {
    const token = pendingToken(await call('delete_customer', { customerId: 'cus_2' }));
    clock.advance(301);
    const result = await call('confirm', { token });
    expect(result.structuredContent?.['code']).toBe('expired');
    expect(deleted).toEqual([]);
  });

  it('refuses a token for a tool that is not countersigned', async () => {
    const token = countersign.preview({ name: 'get_customer', arguments: { customerId: 'cus_3' } }).token;
    const result = await call('confirm', { token });
    expect(result.structuredContent?.['code']).toBe('wrong_tool');
  });

  it('refuses garbage as malformed', async () => {
    const result = await call('confirm', { token: 'not-a-token' });
    expect(result.isError).toBe(true);
    expect(result.structuredContent?.['code']).toBe('malformed');
  });

  it('leaves tools without the decorator alone', async () => {
    const result = await call('get_customer', { customerId: 'cus_4' });
    expect(JSON.parse(result.content[0]?.text ?? '')).toEqual({ customerId: 'cus_4' });
  });
});

describe('MCP wrapper with an audience resolver', () => {
  let app: INestApplication;
  const audience = (context: McpContext): string | undefined => {
    const header = (context.request as { headers?: Record<string, unknown> } | undefined)?.headers?.[
      'x-user'
    ];
    return typeof header === 'string' ? header : undefined;
  };

  beforeAll(async () => {
    ({ app } = await start(audience));
  });
  afterAll(async () => {
    await app.close();
  });

  it('binds the preview to the approver and refuses anyone else, unspent', async () => {
    const alice = await connectMcpClient(app, { headers: { 'x-user': 'alice' } });
    const mallory = await connectMcpClient(app, { headers: { 'x-user': 'mallory' } });
    try {
      const preview = (await alice.callTool({
        name: 'delete_customer',
        arguments: { customerId: 'cus_9' },
      })) as ToolResult;
      const token = pendingToken(preview);

      const stolen = (await mallory.callTool({ name: 'confirm', arguments: { token } })) as ToolResult;
      expect(stolen.structuredContent?.['code']).toBe('wrong_audience');

      const approved = (await alice.callTool({ name: 'confirm', arguments: { token } })) as ToolResult;
      expect(approved.isError).toBeFalsy();
      expect(deleted).toContain('cus_9');
    } finally {
      await alice.close();
      await mallory.close();
    }
  });
});
