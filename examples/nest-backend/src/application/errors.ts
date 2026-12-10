/** No customer is left for the agent to act on. */
export class NothingToProposeError extends Error {}

/** The verified call names a tool this service does not execute, or its arguments are invalid. */
export class UnsupportedToolError extends Error {}

/** The agent is asked too often; the caller should wait and try again. */
export class AgentRateLimitedError extends Error {}

/** The model provider failed, timed out, or answered with something that is not a valid tool call. */
export class AgentFailedError extends Error {}
