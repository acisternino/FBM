import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { prescanJson } from "./prescan";

const EXAMPLE_FILE = "/home/andrea/Development/bookmarks-2026-12-26.json";

describe("prescanJson", () => {
  it("passes valid JSON and the real example document", () => {
    expect(prescanJson('{"a":1,"b":{"c":[true,false,null,"x"]}}')).toEqual({ ok: true, findings: [] });
    if (existsSync(EXAMPLE_FILE)) {
      const text = readFileSync(EXAMPLE_FILE, "utf8");
      const result = prescanJson(text);
      expect(result.findings).toEqual([]);
      expect(result.ok).toBe(true);
    }
  });

  it("reports duplicate keys in the same object with decoded key, pointer and position", () => {
    const text = '{\n  "a": 1,\n  "b": 2,\n  "a": 3\n}';
    const result = prescanJson(text);
    expect(result.ok).toBe(false);
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0];
    expect(finding.code).toBe("duplicate-key");
    expect(finding.key).toBe("a");
    expect(finding.path).toBe("/a");
    expect(finding.line).toBe(4);
    expect(finding.column).toBe(3);
    expect(finding.firstLine).toBe(2);
    expect(finding.message).toContain('Duplicate object key "a"');
  });

  it("reports nested duplicate keys and escaped-equivalent keys", () => {
    const nested = prescanJson('{"x":{"y":1,"y":2}}');
    expect(nested.ok).toBe(false);
    expect(nested.findings[0]).toMatchObject({
      code: "duplicate-key",
      key: "y",
      path: "/x/y",
    });

    const escaped = prescanJson('{"title":1,"\\u0074itle":2}');
    expect(escaped.ok).toBe(false);
    expect(escaped.findings[0]).toMatchObject({
      code: "duplicate-key",
      key: "title",
      path: "/title",
    });
  });

  it("allows the same key in different objects", () => {
    const result = prescanJson('{"a":{"title":1},"b":{"title":2},"arr":[{"title":3}]}');
    expect(result.ok).toBe(true);
    expect(result.findings).toEqual([]);
  });

  it("tokenizes strings with braces, brackets, quotes and escapes without false positives", () => {
    const text =
      '{"a":"{\\"x\\":1,\\"x\\":2} [not an array] \\\\ \\"","b":"[1,2,]","c":"\\u007b\\u007d"}';
    const result = prescanJson(text);
    expect(result.ok).toBe(true);
    expect(result.findings).toEqual([]);
  });

  it("finds duplicates inside nested arrays", () => {
    const result = prescanJson('{"arr":[{"k":1},{"k":1,"k":2}]}');
    expect(result.ok).toBe(false);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      code: "duplicate-key",
      key: "k",
      path: "/arr/1/k",
    });
  });

  it("rejects integer tokens outside ±(2^53−1) and exponent overflow", () => {
    expect(prescanJson("[9007199254740991,-9007199254740991]").ok).toBe(true);

    for (const token of [
      "9007199254740992",
      "-9007199254740992",
      "9007199254740993",
      "1e20",
      "-1e20",
    ]) {
      const result = prescanJson(`{"v":${token}}`);
      expect(result.ok, token).toBe(false);
      expect(result.findings[0].code, token).toBe("unsafe-integer");
      expect(result.findings[0].token, token).toBe(token);
      expect(result.findings[0].path).toBe("/v");
    }

    for (const token of ["1e400", "-1e400"]) {
      const result = prescanJson(`{"v":${token}}`);
      expect(result.ok, token).toBe(false);
      expect(result.findings[0].code, token).toBe("non-finite");
      expect(result.findings[0].token, token).toBe(token);
    }
  });

  it("allows float/decimal tokens including 1.5, 1.0 and 1e-3", () => {
    const result = prescanJson("[1.5,1.0,1e-3,0,1e3,-0.25,9007199254740991.0]");
    expect(result.ok).toBe(true);
    expect(result.findings).toEqual([]);
  });

  it("rejects unsafe integer-valued decimal/exponent tokens", () => {
    for (const token of [
      "9007199254740992.0",
      "9007199254740993.0",
      "1.0e20",
      "-1.0e20",
      "9007199254740993.5e1",
    ]) {
      const result = prescanJson(`{"v":${token}}`);
      expect(result.ok, token).toBe(false);
      expect(result.findings[0].code, token).toBe("unsafe-integer");
      expect(result.findings[0].path).toBe("/v");
    }
  });

  it("fails closed on extreme JSON nesting without overflowing the stack", () => {
    const depth = 20000;
    const text = "[".repeat(depth) + "1" + "]".repeat(depth);
    const result = prescanJson(text);
    expect(result.ok).toBe(false);
    expect(result.findings.some((f) => f.code === "depth-limit")).toBe(true);
  });

  it("scans a 20k-node multi-MB document in a single fast pass", () => {
    const children = Array.from({ length: 20000 }, (_, i) =>
      `{"guid":"n${String(i).padStart(11, "0")}","title":"Node ${i}","uri":"https://example.com/${i}"}`,
    );
    const text = `{"guid":"root________","children":[${children.join(",")}]}`;
    expect(text.length).toBeGreaterThan(1_000_000);
    const started = performance.now();
    const result = prescanJson(text);
    const elapsed = performance.now() - started;
    expect(result.ok).toBe(true);
    expect(elapsed).toBeLessThan(3000);
  });
});
