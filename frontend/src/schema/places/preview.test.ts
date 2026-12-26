import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MINIMAL_PLACES_BACKUP,
  MINIMAL_PLACES_BACKUP_JSON,
  MINIMAL_PLACES_NODE_COUNT,
} from "./fixtures/minimal";
import { countNodes, formatPlacesJson, parsePlacesPreview } from "./preview";

const EXAMPLE_FILE = "/home/andrea/Development/bookmarks-2026-12-26.json";

describe("Places vertical-slice preview", () => {
  it("counts nodes in the minimal fixture", () => {
    const preview = parsePlacesPreview(MINIMAL_PLACES_BACKUP_JSON);
    expect(preview.nodeCount).toBe(MINIMAL_PLACES_NODE_COUNT);
    expect(countNodes(preview.document)).toBe(MINIMAL_PLACES_NODE_COUNT);
  });

  it.skipIf(!existsSync(EXAMPLE_FILE))("loads the real example document with 5,190 nodes", () => {
    const text = readFileSync(EXAMPLE_FILE, "utf8");
    const preview = parsePlacesPreview(text);
    expect(preview.nodeCount).toBe(5190);
  });

  it.skipIf(!existsSync(EXAMPLE_FILE))("formats output as 2-space indented UTF-8 with trailing newline", () => {
    const text = readFileSync(EXAMPLE_FILE, "utf8");
    const preview = parsePlacesPreview(text);
    const formatted = formatPlacesJson(preview.document);
    const lines = formatted.split("\n");
    expect(formatted.endsWith("\n")).toBe(true);
    expect(formatted.endsWith("\n\n")).toBe(false);
    expect(lines[1]).toBe('  "guid": "root________",');
    expect(formatted).not.toContain("\t");
    expect(JSON.parse(formatted)).toEqual(JSON.parse(text));
    // Raw non-ASCII and HTML-sensitive characters are not escaped by JSON.stringify.
    expect(formatted).toContain("Mozilla Firefox");
  });

  it("preserves &, <, > and non-ASCII text verbatim", () => {
    const doc = {
      guid: "root________",
      title: "A & B < C > D",
      note: "trailing\u00a0nbsp",
      emoji: "😀",
      children: [],
    };
    const formatted = formatPlacesJson(doc);
    expect(formatted).toContain('"title": "A & B < C > D"');
    expect(formatted).toContain('"note": "trailing\u00a0nbsp"');
    expect(formatted).toContain("😀");
    expect(formatted.endsWith("\n")).toBe(true);
    expect(JSON.parse(formatted)).toEqual(doc);
  });

  it("is deterministic across save -> reopen -> save", () => {
    const first = formatPlacesJson(MINIMAL_PLACES_BACKUP);
    const second = formatPlacesJson(JSON.parse(first) as Record<string, unknown>);
    expect(second).toBe(first);
    expect(first).toBe(JSON.stringify(MINIMAL_PLACES_BACKUP, null, 2) + "\n");
  });

  it("rejects non-object top-level JSON", () => {
    expect(() => parsePlacesPreview("[]")).toThrow(/not an object/i);
    expect(() => parsePlacesPreview("42")).toThrow(/not an object/i);
    expect(() => parsePlacesPreview("{")).toThrow();
  });
});
