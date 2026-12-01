import { InvalidToolCallError } from './errors.ts';

/** A JSON value as it can travel inside a token. */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** Largest integer both JavaScript and Python serialise identically. */
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_DEPTH = 32;

/**
 * Serialises a JSON value deterministically: object keys sorted by UTF-16 code units,
 * no whitespace, numbers in ECMAScript form (RFC 8785 style). The Python package
 * implements the same rules, so both produce byte-identical tokens.
 */
export function canonicalJson(value: unknown): string {
  return serialise(value, 0);
}

function serialise(value: unknown, depth: number): string {
  if (depth > MAX_DEPTH) throw new InvalidToolCallError(`arguments nest deeper than ${MAX_DEPTH} levels`);
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'string':
      return serialiseString(value);
    case 'number':
      return serialiseNumber(value);
    case 'object':
      return Array.isArray(value) ? serialiseArray(value, depth) : serialiseObject(value, depth);
    default:
      throw new InvalidToolCallError(`unsupported JSON value of type ${typeof value}`);
  }
}

function serialiseString(value: string): string {
  if (!value.isWellFormed()) throw new InvalidToolCallError('strings must be valid Unicode');
  return JSON.stringify(value);
}

function serialiseNumber(value: number): string {
  if (!Number.isFinite(value)) throw new InvalidToolCallError('numbers must be finite');
  if (Number.isInteger(value) && Math.abs(value) > MAX_SAFE) {
    throw new InvalidToolCallError('integers must fit in 53 bits; send large ids as strings');
  }
  return String(value); // String(-0) is '0', as in RFC 8785
}

function serialiseArray(items: unknown[], depth: number): string {
  return `[${items.map((item) => serialise(item, depth + 1)).join(',')}]`;
}

function serialiseObject(value: object, depth: number): string {
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new InvalidToolCallError('only plain objects can be serialised');
  }
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const body = entries.map(([k, v]) => `${serialiseString(k)}:${serialise(v, depth + 1)}`);
  return `{${body.join(',')}}`;
}
