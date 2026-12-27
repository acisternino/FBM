/**
 * Rewrites and detects `place:` URI references to copied/removed guids
 * (plan §7, §11). Only exact `parent=<guid>` query parameters are handled;
 * other query forms, external guids and references in unknown fields stay
 * untouched.
 */
import { setOwn } from "./safe";

/**
 * Shared place-query token visitor. The visitor receives each exact,
 * case-sensitive `parent` value and may return a replacement value. Returning
 * `undefined` preserves the original token. Both rewriting and detection use
 * this function so their parsing semantics cannot drift.
 */
function visitPlaceParentValues(
  uri: string,
  visitor: (value: string) => string | undefined,
): string {
  const prefixMatch = /^place:/i.exec(uri);
  if (!prefixMatch) return uri;
  const prefix = uri.slice(0, prefixMatch[0].length);
  const remainder = uri.slice(prefix.length);
  const qIndex = remainder.indexOf("?");
  if (qIndex >= 0) {
    // Keep any text before ? (none observed in Places, but preserve it).
    const before = remainder.slice(0, qIndex);
    const query = remainder.slice(qIndex + 1);
    return `${prefix}${before}?${visitPlaceQuery(query, visitor)}`;
  }
  return `${prefix}${visitPlaceQuery(remainder, visitor)}`;
}

function visitPlaceQuery(
  query: string,
  visitor: (value: string) => string | undefined,
): string {
  if (query.length === 0) return query;
  const parts = query.split("&").map((part) => {
    const eq = part.indexOf("=");
    if (eq <= 0) return part;
    const key = part.slice(0, eq);
    if (key !== "parent") return part;
    const value = part.slice(eq + 1);
    const replacement = visitor(value);
    return replacement === undefined ? part : `${key}=${replacement}`;
  });
  return parts.join("&");
}

export function rewritePlaceUri(uri: string, guidMap: ReadonlyMap<string, string>): string {
  return visitPlaceParentValues(uri, (value) => {
    const mapped = guidMap.get(value);
    return mapped ? mapped : undefined;
  });
}

/**
 * Returns removed guids referenced by exact `parent=` query tokens, in query
 * order. Values are not URI-decoded or normalized; repeated parameters are
 * returned repeatedly so callers can apply their own deduplication policy.
 */
export function findPlaceReferenceIds(
  uri: string,
  removedGuids: ReadonlySet<string>,
): string[] {
  const matches: string[] = [];
  if (removedGuids.size === 0) return matches;
  visitPlaceParentValues(uri, (value) => {
    if (removedGuids.has(value)) matches.push(value);
    return undefined;
  });
  return matches;
}

/**
 * Returns a shallow-copied raw node with `uri` rewritten when it is a
 * `place:` URI. Unknown fields are left untouched.
 */
export function rewriteCopiedReferences(
  raw: Record<string, unknown>,
  guidMap: ReadonlyMap<string, string>,
): Record<string, unknown> {
  if (typeof raw.uri !== "string") return raw;
  const rewritten = rewritePlaceUri(raw.uri, guidMap);
  if (rewritten === raw.uri) return raw;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    setOwn(out, key, key === "uri" ? rewritten : raw[key]);
  }
  return out;
}
