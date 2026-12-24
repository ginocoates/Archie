import type { Model } from "./types";

/** History accepts validated, immutable model values. Keep their exact content
 * but reuse unchanged subtrees, including across browser/server copies. */
export function reuseRevision(previous: Model, next: Model): Model {
  return reuseValue(previous, next) as Model;
}

function reuseValue(previous: unknown, next: unknown): unknown {
  if (Object.is(previous, next)) return previous;
  if (!previous || !next || typeof previous !== "object" || typeof next !== "object") return next;

  if (Array.isArray(previous) && Array.isArray(next)) {
    let allMatch = previous.length === next.length;
    let result: unknown[] | undefined;
    for (let i = 0; i < next.length; i++) {
      const item = reuseValue(previous[i], next[i]);
      if (!Object.is(item, previous[i])) allMatch = false;
      if (!result && !Object.is(item, next[i])) result = next.slice(0, i);
      result?.push(item);
    }
    return allMatch ? previous : (result ?? next);
  }
  if (Array.isArray(previous) || Array.isArray(next)) return next;

  const before = previous as Record<string, unknown>;
  const after = next as Record<string, unknown>;
  const keys = Object.keys(after);
  let allMatch = Object.keys(before).length === keys.length;
  let result: Record<string, unknown> | undefined;
  for (const key of keys) {
    if (!Object.hasOwn(before, key)) {
      allMatch = false;
      continue;
    }
    const item = reuseValue(before[key], after[key]);
    if (!Object.is(item, before[key])) allMatch = false;
    if (!Object.is(item, after[key])) {
      result ??= { ...after };
      result[key] = item;
    }
  }
  return allMatch ? previous : (result ?? next);
}
