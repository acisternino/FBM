/**
 * Rewrites `place:` URI references to copied guids (plan §7, §11).
 * Currently only `parent=<guid>` parameters are rewritten; other query forms,
 * external guids and references in unknown fields stay untouched.
 */
import { setOwn } from "./safe";

export function rewritePlaceUri(uri: string, guidMap: ReadonlyMap<string, string>): string {
  if (!/^place:/i.test(uri)) return uri;
  const prefixMatch = /^place:/i.exec(uri);
  if (!prefixMatch) return uri;
  const prefix = uri.slice(0, prefixMatch[0].length);
  let query = uri.slice(prefix.length);
  let questionMark = "";
  const qIndex = query.indexOf("?");
  if (qIndex >= 0) {
    questionMark = "?";
    query = query.slice(qIndex + 1);
    // Keep any text before ? (none observed in Places, but preserve it).
    const before = uri.slice(prefix.length, prefix.length + qIndex);
    return `${prefix}${before}${questionMark}${rewriteQuery(query, guidMap)}`;
  }
  return `${prefix}${rewriteQuery(query, guidMap)}`;
}

function rewriteQuery(query: string, guidMap: ReadonlyMap<string, string>): string {
  if (query.length === 0) return query;
  const parts = query.split("&").map((part) => {
    const eq = part.indexOf("=");
    if (eq <= 0) return part;
    const key = part.slice(0, eq);
    if (key !== "parent") return part;
    const value = part.slice(eq + 1);
    const mapped = guidMap.get(value);
    return mapped ? `${key}=${mapped}` : part;
  });
  return parts.join("&");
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
