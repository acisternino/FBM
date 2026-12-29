/**
 * Classification for the explicit "Open in Firefox" command. This is deliberately
 * stricter than the editor's preservation-oriented URI_RE. Accepted strings are
 * returned unchanged; no JavaScript URL normalization is performed.
 */

export type OpenUriScheme = "http" | "https" | "place";

export type OpenUriAssessment =
  | { ok: true; uri: string; scheme: OpenUriScheme }
  | { ok: false; reason: string };

const SCHEME_RE = /^([A-Za-z][A-Za-z0-9+.\-]*):/;

function isRejectedCodePoint(codePoint: number): boolean {
  return (
    codePoint <= 0x20 ||
    (codePoint >= 0x7f && codePoint <= 0x9f) ||
    (codePoint >= 0xd800 && codePoint <= 0xdfff) ||
    codePoint === 0x00a0 ||
    codePoint === 0x1680 ||
    (codePoint >= 0x2000 && codePoint <= 0x200a) ||
    codePoint === 0x2028 ||
    codePoint === 0x2029 ||
    codePoint === 0x202f ||
    codePoint === 0x205f ||
    codePoint === 0x3000 ||
    codePoint === 0xfeff
  );
}

function hasRejectedCodePoint(value: string): boolean {
  for (const character of value) {
    if (isRejectedCodePoint(character.codePointAt(0)!)) return true;
  }
  return false;
}

function isValidPort(port: string): boolean {
  if (!/^[0-9]+$/.test(port)) return false;
  const numeric = Number(port);
  return Number.isSafeInteger(numeric) && numeric >= 0 && numeric <= 65535;
}

/** Non-normalizing authority check shared conceptually with the Go validator. */
function hasValidHttpAuthority(authority: string): boolean {
  if (!authority || authority.includes("\\")) return false;
  const hostPort = authority.slice(authority.lastIndexOf("@") + 1);
  if (!hostPort) return false;

  if (hostPort.startsWith("[")) {
    const close = hostPort.indexOf("]");
    if (close <= 1) return false;
    const remainder = hostPort.slice(close + 1);
    if (!remainder) return true;
    return remainder.startsWith(":") && isValidPort(remainder.slice(1));
  }
  if (hostPort.includes("[") || hostPort.includes("]")) return false;

  const firstColon = hostPort.indexOf(":");
  const lastColon = hostPort.lastIndexOf(":");
  if (firstColon !== lastColon) return false;
  if (lastColon < 0) return hostPort.length > 0;

  const host = hostPort.slice(0, lastColon);
  const port = hostPort.slice(lastColon + 1);
  return host.length > 0 && isValidPort(port);
}

export function assessOpenInFirefoxUri(value: unknown): OpenUriAssessment {
  if (typeof value !== "string" || value.length === 0) {
    return { ok: false, reason: "Bookmark URI is missing or empty." };
  }
  if (hasRejectedCodePoint(value)) {
    return {
      ok: false,
      reason: "Bookmark URI contains rejected control, whitespace, or surrogate characters.",
    };
  }

  const match = SCHEME_RE.exec(value);
  if (!match) return { ok: false, reason: "Bookmark URI has no valid scheme." };
  const scheme = match[1].toLowerCase();
  if (scheme !== "http" && scheme !== "https" && scheme !== "place") {
    return {
      ok: false,
      reason: `URI scheme "${match[1]}" is not supported by Open in Firefox.`,
    };
  }

  const remainder = value.slice(match[0].length);
  if (scheme === "place") {
    const query = remainder.startsWith("?") ? remainder.slice(1) : remainder;
    if (!query) {
      return { ok: false, reason: "Firefox place: bookmarks require a nonempty query." };
    }
    return { ok: true, uri: value, scheme };
  }

  if (!remainder.startsWith("//")) {
    return {
      ok: false,
      reason: "HTTP(S) bookmarks require a literal // authority with a nonempty host.",
    };
  }
  const afterSlashes = remainder.slice(2);
  const authorityEnd = afterSlashes.search(/[/?#]/);
  const authority = authorityEnd < 0 ? afterSlashes : afterSlashes.slice(0, authorityEnd);
  if (!hasValidHttpAuthority(authority)) {
    return {
      ok: false,
      reason: "HTTP(S) bookmarks require a valid authority with a nonempty host and valid port.",
    };
  }
  return { ok: true, uri: value, scheme };
}
