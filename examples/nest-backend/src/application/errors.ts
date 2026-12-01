/** No customer is left for the agent to act on. */
export class NothingToProposeError extends Error {}

/** The verified call names a tool this service does not execute, or its arguments are invalid. */
export class UnsupportedToolError extends Error {}
