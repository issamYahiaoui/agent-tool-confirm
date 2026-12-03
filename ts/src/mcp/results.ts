import type { CallToolResult } from '@modelcontextprotocol/server';
import type { Preview } from '../application/countersign.ts';
import { CountersignError } from '../domain/errors.ts';

/** What the model gets back instead of an execution: the token, and what it covers. */
export function previewResult(preview: Preview, confirmTool: string): CallToolResult {
  const pending = {
    status: 'pending_approval',
    token: preview.token,
    call: preview.call,
    expiresAt: preview.expiresAt,
  };
  return {
    content: [
      {
        type: 'text',
        text:
          `Not executed. "${preview.call.name}" needs a human to approve it. ` +
          `Show the user this call, and if they approve, call "${confirmTool}" with the token.\n` +
          JSON.stringify(pending),
      },
    ],
    structuredContent: pending,
  };
}

/** A refusal the model can read: the stable error code first, then the reason. */
export function refusalResult(error: CountersignError): CallToolResult {
  return {
    content: [{ type: 'text', text: `${error.code}: ${error.message}` }],
    structuredContent: { status: 'refused', code: error.code, message: error.message },
    isError: true,
  };
}
