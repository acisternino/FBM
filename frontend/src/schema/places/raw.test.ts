import { describe, expect, it } from "vitest";
import { isCompressedBackup, parseRaw, RawParseError } from "./raw";
import { cloneJson, createValidPlacesDoc, makeBookmark, makeFolder } from "./fixtures/builders";

describe("parseRaw occurrence tree", () => {
  it("assigns one OccId per object occurrence regardless of guid", () => {
    const doc = createValidPlacesDoc();
    const raw = parseRaw(doc);
    expect(raw.rootOccId).toBe("occ-0");
    expect(raw.nodeCount).toBe(9);
    expect(raw.order).toHaveLength(9);
    // Duplicate guids still get distinct occurrences.
    const duplicate = cloneJson(doc) as Record<string, unknown>;
    const menu = (duplicate.children as Record<string, unknown>[])[0];
    const child = (menu.children as Record<string, unknown>[])[0];
    child.guid = menu.guid;
    const rawDup = parseRaw(duplicate);
    expect(rawDup.nodeCount).toBe(9);
    expect(new Set(rawDup.order).size).toBe(9);
    expect(rawDup.occurrences["occ-0"].path).toBe("");
    expect(rawDup.occurrences["occ-1"].path).toBe("/children/0");
    expect(rawDup.occurrences["occ-2"].path).toBe("/children/0/children/0");
  });

  it("keeps original objects and child arrays as-is", () => {
    const doc = createValidPlacesDoc();
    const raw = parseRaw(doc);
    const rootOcc = raw.occurrences[raw.rootOccId];
    expect(rootOcc.object).toBe(doc);
    expect(rootOcc.object.children).toBe(doc.children);
  });

  it("represents malformed children and non-object entries without losing occurrences", () => {
    const doc = createValidPlacesDoc() as Record<string, unknown>;
    const menu = (doc.children as Record<string, unknown>[])[0];
    const folderWithBadChildren = makeFolder({
      guid: "zzzzzzzzzzzz",
      title: "Bad",
      index: 1,
      id: 200,
      children: [{ guid: "yyyyyyyyyyyy", type: "text/x-moz-place", index: 0 }, 42, null, "text"],
    });
    (menu.children as unknown[]).push(folderWithBadChildren);
    const alsoBad = makeFolder({
      guid: "xxxxxxxxxxxx",
      title: "NotArray",
      index: 2,
      id: 201,
      children: "nope",
    });
    (menu.children as unknown[]).push(alsoBad);

    const raw = parseRaw(doc);
    const badOcc = raw.order.map((id) => raw.occurrences[id]).find((o) => o.object.guid === "zzzzzzzzzzzz")!;
    expect(badOcc.children).toHaveLength(4);
    expect(badOcc.children[0].occId).not.toBeNull();
    expect(badOcc.children[1].occId).toBeNull();
    expect(badOcc.children[1].value).toBe(42);
    expect(badOcc.children[2].value).toBeNull();
    expect(badOcc.children[3].occId).toBeNull();
    expect(badOcc.children[1].issue).toBeTruthy();

    const notArrayOcc = raw.order
      .map((id) => raw.occurrences[id])
      .find((o) => o.object.guid === "xxxxxxxxxxxx")!;
    expect(notArrayOcc.childrenIssue).toBeTruthy();
    expect(notArrayOcc.children).toHaveLength(0);
  });

  it("rejects non-object top-level values with RawParseError", () => {
    expect(() => parseRaw([])).toThrow(RawParseError);
    expect(() => parseRaw("text")).toThrow(/not an object/i);
    expect(() => parseRaw(null)).toThrow(/not an object/i);
  });

  it("treats __proto__ keys as plain data and keeps them as own properties", () => {
    const parsed = JSON.parse('{"__proto__":{"polluted":true},"constructor":"x","guid":"root________"}') as Record<string, unknown>;
    const raw = parseRaw(parsed);
    expect(Object.prototype.hasOwnProperty.call(raw.root, "__proto__")).toBe(true);
    expect(raw.root.constructor).toBe("x");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("detects compressed mozLz40 backups without decompressing", () => {
    expect(isCompressedBackup("mozLz40\u0000\u0001\u0002rest")).toBe(true);
    expect(isCompressedBackup(new Uint8Array([0x6d, 0x6f, 0x7a, 0x4c, 0x7a, 0x34, 0x30, 0x00, 1]))).toBe(true);
    expect(isCompressedBackup('{"guid":"root________"}')).toBe(false);
  });

  it("creates occurrences for opaque nodes with children", () => {
    const doc = createValidPlacesDoc() as Record<string, unknown>;
    const menu = (doc.children as Record<string, unknown>[])[0];
    (menu.children as unknown[]).push(
      makeFolder({
        guid: "opaque______",
        title: "Opaque folder",
        index: 1,
        id: 202,
        type: "application/x-future-container",
        typeCode: 77,
        children: [makeBookmark({ guid: "opaquechild1", index: 0, id: 203 })],
      }),
    );
    const raw = parseRaw(doc);
    const occ = raw.order.map((id) => raw.occurrences[id]).find((o) => o.object.guid === "opaque______")!;
    expect(occ.childOccIds).toHaveLength(1);
    expect(raw.occurrences[occ.childOccIds[0]].object.guid).toBe("opaquechild1");
  });
});
