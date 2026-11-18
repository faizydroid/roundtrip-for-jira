// Safe JSON helpers. Every document that reaches the library is untrusted, so values are
// validated and cloned before use, and keys such as "__proto__" stay plain data.

export type Json = null | boolean | number | string | Json[] | JsonObject;
export interface JsonObject {
  [key: string]: Json;
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function hasOwn(object: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/** Reads an own property without touching the prototype chain. */
export function own(object: Record<string, unknown>, key: string): unknown {
  return hasOwn(object, key) ? object[key] : undefined;
}

/** Sets a property as plain data, even when the key is "__proto__". */
export function setOwn(object: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(object, key, { value, enumerable: true, writable: true, configurable: true });
}

export type CloneResult = { ok: true; value: Json } | { ok: false; reason: string };

/**
 * Validates that a value is plain JSON and returns a deep copy.
 * Fails on functions, undefined, symbols, bigints, non-finite numbers, cycles and excessive depth.
 */
export function cloneJson(value: unknown, maxDepth: number): CloneResult {
  let failure: string | null = null;
  const visit = (v: unknown, depth: number, path: string): Json => {
    if (failure !== null) return null;
    if (depth > maxDepth) {
      failure = `the document is nested more than ${maxDepth} levels deep (at ${path})`;
      return null;
    }
    if (v === null) return null;
    switch (typeof v) {
      case 'string':
      case 'boolean':
        return v;
      case 'number':
        if (!Number.isFinite(v)) {
          failure = `a number at ${path} isn't finite`;
          return null;
        }
        return v;
      case 'object': {
        if (Array.isArray(v)) {
          const out: Json[] = [];
          for (let i = 0; i < v.length; i++) {
            out.push(visit(v[i], depth + 1, `${path}[${i}]`));
            if (failure !== null) return null;
          }
          return out;
        }
        const proto: unknown = Object.getPrototypeOf(v);
        if (proto !== Object.prototype && proto !== null) {
          failure = `the value at ${path} isn't a plain JSON object`;
          return null;
        }
        const out: JsonObject = {};
        for (const key of Object.keys(v)) {
          const item = visit((v as Record<string, unknown>)[key], depth + 1, `${path}.${key}`);
          if (failure !== null) return null;
          setOwn(out as Record<string, unknown>, key, item);
        }
        return out;
      }
      default:
        failure = `the value at ${path} isn't JSON (${typeof v})`;
        return null;
    }
  };
  const result = visit(value, 0, '$');
  return failure !== null ? { ok: false, reason: failure } : { ok: true, value: result };
}

/** Deep copy of a value already known to be JSON. */
export function copyJson<T extends Json>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => copyJson(item)) as T;
  const out: JsonObject = {};
  for (const key of Object.keys(value)) {
    setOwn(out as Record<string, unknown>, key, copyJson((value as JsonObject)[key] as Json));
  }
  return out as T;
}

/** JSON equality: key order doesn't count, everything else does. */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!jsonEqual(a[i], b[i])) return false;
    return true;
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const key of ka) {
    if (!hasOwn(b, key)) return false;
    if (!jsonEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false;
  }
  return true;
}

/** JSON with object keys sorted, so equal documents always give the same string. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const keys = Object.keys(value).sort();
  const parts = keys.map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`);
  return `{${parts.join(',')}}`;
}
