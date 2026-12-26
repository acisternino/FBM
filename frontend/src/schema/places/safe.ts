/**
 * Small helpers for treating special keys (`__proto__`, `constructor`, etc.)
 * as plain data and for JSON Pointer formatting.
 */

import { MAX_JSON_NESTING } from "./limits";

export function hasOwn(obj: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function setOwn<T extends object>(obj: T, key: string, value: unknown): void {
  Object.defineProperty(obj, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

export function deleteOwn(obj: object, key: string): void {
  delete (obj as Record<string, unknown>)[key];
}

function cloneValue<T>(value: T, depth: number): T {
  if (depth > MAX_JSON_NESTING) {
    throw new Error(`JSON nesting exceeds the maximum supported depth of ${MAX_JSON_NESTING}.`);
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item, depth + 1)) as unknown as T;
  }
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      setOwn(out, key, cloneValue(value[key], depth + 1));
    }
    return out as T;
  }
  return value;
}

/** Deep-clones JSON-compatible data without triggering prototype setters. */
export function cloneJsonValue<T>(value: T): T {
  return cloneValue(value, 0);
}

export function escapeJsonPointerSegment(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

export function joinJsonPointer(base: string, segment: string | number): string {
  return `${base}/${escapeJsonPointerSegment(String(segment))}`;
}

export function parseJsonPointer(pointer: string): string[] {
  if (pointer === "") return [];
  return pointer
    .slice(1)
    .split("/")
    .map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"));
}

export function valuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => valuesEqual(v, b[i]));
  }
  if (isRecord(a) && isRecord(b)) {
    const ak = Object.keys(a);
    const bk = Object.keys(b);
    return ak.length === bk.length && ak.every((k, i) => k === bk[i] && valuesEqual(a[k], b[k]));
  }
  return false;
}

export function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
