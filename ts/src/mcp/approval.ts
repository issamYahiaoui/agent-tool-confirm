import { AsyncLocalStorage } from 'node:async_hooks';
import type { McpContext } from '@nestjs/mcp';
import type { VerifiedCall } from '../application/countersign.ts';

/** Injection token for the MCP module options. */
export const COUNTERSIGN_MCP_OPTIONS = Symbol('countersign:mcp-options');

/** `_meta` key advertised on every wrapped tool, so clients and the confirm tool can tell them apart. */
export const APPROVAL_META_KEY = 'io.github.issamyahiaoui/countersign';

/** Name of the tool that executes an approved call. */
export const CONFIRM_TOOL = 'confirm';

/** Reads the approver from an MCP call, for example `ctx.authInfo?.clientId`. */
export type McpAudienceResolver = (context: McpContext) => string | undefined | Promise<string | undefined>;

export interface CountersignMcpOptions {
  /**
   * Resolves the approver for an MCP call. A preview is bound to it, and the confirm tool refuses
   * the token as `wrong_audience` when another approver (or none) presents it.
   */
  readonly audience?: McpAudienceResolver;
}

/**
 * Set only while the confirm tool runs a wrapped tool with the call read from a token it has
 * just verified and spent. A wrapped tool executes inside this scope and nowhere else.
 */
export const approvedCall = new AsyncLocalStorage<VerifiedCall>();
