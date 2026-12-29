import { describe, expect, it } from "vitest";
import { assessOpenInFirefoxUri } from "./openUri";

describe("assessOpenInFirefoxUri", () => {
  it.each([
    "http://example.com",
    "HTTPS://example.com/a?x=1&y=%20#z",
    "https://user:pass@example.com:443/path",
    "http://localhost:8080/",
    "https://example.com:0/",
    "https://example.com:00080/",
    "https://[::1]",
    "https://[::1]:8443/a",
    "https://bücher.example/✓",
  ])("accepts supported URI %s without normalization", (uri) => {
    const result = assessOpenInFirefoxUri(uri);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.uri).toBe(uri);
  });

  it.each([
    undefined,
    null,
    42,
    "",
    "example.com",
    "https:foo",
    "https:/path",
    "https:///path",
    "https://",
    "https://user@:80",
    "https://example.com:",
    "https://example.com:abc",
    "https://example.com:65536",
    "https://::1/",
    "https://[::1",
    "https://[]/",
    "https://exa mple.com",
    "https://example.com/\n",
    "https://example.com/\u0000",
    "https://example.com/\u0085",
    "https://example.com/\u00a0",
    "https://example.com/\u1680",
    "https://example.com/\u2000",
    "https://example.com/\u2028",
    "https://example.com/\u202f",
    "https://example.com/\u205f",
    "https://example.com/\u3000",
    "https://example.com/\ufeff",
    "https://example.com/\ud800",
    "javascript:alert(1)",
    "data:text/html,hello",
    "file:///etc/passwd",
    "ftp://example.com/file",
    "custom:value",
    "place:parent=menu________&queryType=1",
    "PLACE:?parent=menu________",
    "place:",
    "place:?",
  ])("rejects unsupported or unsafe URI %s", (uri) => {
    expect(assessOpenInFirefoxUri(uri).ok).toBe(false);
  });

  it("returns actionable scheme, authority, smart-query, and code-point reasons", () => {
    expect(assessOpenInFirefoxUri("javascript:alert(1)")).toMatchObject({
      ok: false,
      reason: expect.stringContaining("javascript"),
    });
    expect(assessOpenInFirefoxUri("https:foo")).toMatchObject({
      ok: false,
      reason: expect.stringContaining("//"),
    });
    expect(assessOpenInFirefoxUri("https://")).toMatchObject({
      ok: false,
      reason: expect.stringContaining("authority"),
    });
    expect(assessOpenInFirefoxUri("place:parent=menu________&queryType=1")).toMatchObject({
      ok: false,
      reason: expect.stringContaining("smart queries are not supported"),
    });
    expect(assessOpenInFirefoxUri("https://example.com/\u00a0")).toMatchObject({
      ok: false,
      reason: expect.stringContaining("control"),
    });
  });
});
