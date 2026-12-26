import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { DocumentState } from "../../model/types";
import {
  getChildren,
  getDisplayName,
  getFieldDescriptors,
  getKind,
  describeNodeForInspector,
  loadPlacesBackup,
  normalizeContainer,
  prepareSave,
  prescanJson,
  projectToDocument,
  ProjectionError,
  serializeDocument,
  validateCandidate,
  validateRaw,
  parseRaw,
  buildNormalizedCandidate,
  touch,
  type LoadPlacesOk,
} from "./adapter";
import {
  cloneJson,
  createRichPlacesDoc,
  createValidPlacesDoc,
  findChild,
  makeBookmark,
  makeFolder,
  makeOpaque,
} from "./fixtures/builders";

const EXAMPLE_FILE = "/home/andrea/Development/bookmarks-2026-12-26.json";

function loadExample(): LoadPlacesOk | null {
  if (!existsSync(EXAMPLE_FILE)) return null;
  const text = readFileSync(EXAMPLE_FILE, "utf8");
  const result = loadPlacesBackup(text);
  expect(result.status).toBe("ok");
  return result as LoadPlacesOk;
}

describe("Places adapter pipeline", () => {
  it("loads the real example into a normalized DocumentState", () => {
    const loaded = loadExample();
    if (!loaded) return;
    const doc = loaded.document;
    expect(loaded.validation.errors).toEqual([]);
    expect(loaded.validation.warnings.map((w) => w.code)).toContain("index-gap");
    expect(doc.rootId).toBe("root________");
    expect(Object.keys(doc.nodes)).toHaveLength(5190);
    const kinds = Object.values(doc.nodes).reduce<Record<string, number>>((acc, node) => {
      acc[node.kind] = (acc[node.kind] ?? 0) + 1;
      return acc;
    }, {});
    expect(kinds).toEqual({ folder: 214, bookmark: 4712, separator: 264 });
    expect(doc.nextId).toBe(8150);
    expect(doc.repairMode).toBe(false);
    expect(getChildren(doc, "root________")).toEqual([
      "menu________",
      "toolbar_____",
      "unfiled_____",
      "mobile______",
    ]);
    expect(doc.nodes["root________"].raw.children).toBeUndefined();
    expect(doc.nodes["menu________"].parentId).toBe("root________");
  });

  it("loads minimal fixtures with zero errors and warnings", () => {
    const result = loadPlacesBackup(JSON.stringify(createValidPlacesDoc()));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.validation.errors).toEqual([]);
    expect(result.validation.warnings).toEqual([]);
    expect(Object.keys(result.document.nodes)).toHaveLength(9);
    expect(result.document.nextId).toBe(14);
  });

  it("loads rich fixtures with warnings and projects opaque nodes with children", () => {
    const rich = createRichPlacesDoc();
    const menu = findChild(rich, "menu________")!;
    (menu.children as unknown[]).push(
      makeOpaque({
        guid: "opaqueaaaaaa",
        index: 5,
        id: 100,
        children: [makeBookmark({ guid: "opaquechild1", index: 0, id: 101 })],
      }),
    );
    const result = loadPlacesBackup(JSON.stringify(rich));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.validation.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(["non-canonical-tags", "unknown-field", "opaque-kind"]),
    );
    const opaque = result.document.nodes["opaqueaaaaaa"];
    expect(opaque.kind).toBe("opaque");
    expect(opaque.children).toEqual(["opaquechild1"]);
    expect(result.document.nodes["opaquechild1"].parentId).toBe("opaqueaaaaaa");
    expect(result.document.nodes["cccccccccccc"].raw.unknownField).toEqual({ nested: [1, 2, 3] });
  });

  it("preserves legacy/extra root-level nodes and pre-existing empty built-in roots with warnings", () => {
    const doc = createValidPlacesDoc() as Record<string, unknown>;
    const rootChildren = doc.children as Record<string, unknown>[];
    rootChildren.push(
      makeFolder({
        guid: "tagsfolder12",
        title: "Tags",
        index: 4,
        id: 50,
        root: "tagsFolder",
      }),
    );
    const mobile = findChild(doc, "mobile______")!;
    delete mobile.children;
    const result = loadPlacesBackup(JSON.stringify(doc));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.validation.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(["legacy-root-node", "empty-builtin-root"]),
    );
    expect(result.document.nodes["tagsfolder12"]).toBeTruthy();
    expect(result.document.nodes["mobile______"].children).toEqual([]);
  });

  it("reports invalid documents as repair mode and unrecoverable ones as not-loadable", () => {
    const duplicate = createValidPlacesDoc();
    const menu = findChild(duplicate, "menu________")!;
    delete (menu.children as Record<string, unknown>[])[0].guid;
    const repair = loadPlacesBackup(JSON.stringify(duplicate));
    expect(repair.status).toBe("repair");
    if (repair.status === "repair") {
      expect(repair.validation.errors.length).toBeGreaterThan(0);
    }

    expect(loadPlacesBackup("{not json").status).toBe("not-loadable");
    expect(loadPlacesBackup("[]").status).toBe("not-loadable");
    expect(loadPlacesBackup("42").status).toBe("not-loadable");

    const dupKeys = loadPlacesBackup('{"a":1,"a":2}');
    expect(dupKeys.status).toBe("not-loadable");
    if (dupKeys.status === "not-loadable") {
      expect(dupKeys.stage).toBe("prescan");
      expect(dupKeys.error).toContain("Duplicate object key");
    }

    const unsafe = loadPlacesBackup('{"a":9007199254740993}');
    expect(unsafe.status).toBe("not-loadable");
    if (unsafe.status === "not-loadable") expect(unsafe.stage).toBe("prescan");

    const compressed = loadPlacesBackup("mozLz40\u0000binary");
    expect(compressed.status).toBe("not-loadable");
    if (compressed.status === "not-loadable") {
      expect(compressed.stage).toBe("compressed");
      expect(compressed.error).toMatch(/compressed/i);
    }
    const jsonlz4 = loadPlacesBackup(JSON.stringify(createValidPlacesDoc()), {
      filePath: "/virtual/bookmarks-2026-12-26.JSONLZ4",
    });
    expect(jsonlz4.status).toBe("not-loadable");
    if (jsonlz4.status === "not-loadable") expect(jsonlz4.stage).toBe("compressed");
  });

  it("serializes the example deterministically with normalized indexes and 2-space indentation", () => {
    const loaded = loadExample();
    if (!loaded) return;
    const { document } = loaded;
    const candidate = buildNormalizedCandidate(document);
    const rootChildren = candidate.children as Record<string, unknown>[];
    expect(rootChildren.map((child) => child.index)).toEqual([0, 1, 2, 3]);

    const serialized = serializeDocument(document);
    expect(serialized.endsWith("\n")).toBe(true);
    expect(serialized.endsWith("\n\n")).toBe(false);
    expect(serialized.charCodeAt(0)).not.toBe(0xfeff);
    expect(serialized.split("\n")[1]).toBe('  "guid": "root________",');
    expect(serialized).toContain("&");
    expect(serialized).not.toContain("\t\"guid\"");

    const prescan = prescanJson(serialized);
    expect(prescan.ok).toBe(true);

    const reparsed = parseRaw(JSON.parse(serialized));
    const validation = validateRaw(reparsed);
    expect(validation.errors).toEqual([]);
    const reprojected = projectToDocument(reparsed);
    expect(Object.keys(reprojected.nodes)).toHaveLength(5190);
    expect(reprojected.nextId).toBe(8150);
    expect(serializeDocument(reprojected)).toBe(serialized);

    const prep = prepareSave(document);
    expect(prep.ok).toBe(true);
    expect(prep.text).toBe(serialized);
    expect(prep.validation.errors).toEqual([]);
    expect(prep.prescan?.ok).toBe(true);
  });

  it("normalizes empty children, root positions and preserves unknown fields / key order", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    // append an unknown field after type; add empty children array to folder
    bm.zzzUnknown = { keep: "& < > 😀" };
    const mobile = findChild(doc, "mobile______")!;
    mobile.children = [];
    const result = loadPlacesBackup(JSON.stringify(doc));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const serialized = serializeDocument(result.document);
    expect(serialized).toContain('"zzzUnknown": {');
    const parsed = JSON.parse(serialized) as Record<string, unknown>;
    const parsedMobile = (parsed.children as Record<string, unknown>[]).find(
      (c) => c.guid === "mobile______",
    )!;
    expect(parsedMobile.children).toBeUndefined();
    const parsedBookmark = ((parsed.children as Record<string, unknown>[])[0].children as Record<string, unknown>[])[0];
    const bookmarkKeys = Object.keys(parsedBookmark);
    expect(bookmarkKeys[bookmarkKeys.length - 1]).toBe("zzzUnknown");
    expect(parsedBookmark.zzzUnknown).toEqual({ keep: "& < > 😀" });
  });

  it("blocks save when the normalized candidate has validation errors", () => {
    const result = loadPlacesBackup(JSON.stringify(createValidPlacesDoc()));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const bad: DocumentState = {
      ...result.document,
      nodes: {
        ...result.document.nodes,
        aaaaaaaaaaaa: {
          ...result.document.nodes["aaaaaaaaaaaa"],
          raw: { ...result.document.nodes["aaaaaaaaaaaa"].raw, title: 42 },
        },
      },
    };
    const prep = prepareSave(bad);
    expect(prep.ok).toBe(false);
    expect(prep.text).toBe("");
    expect(prep.validation.errors.some((e) => e.code === "invalid-title")).toBe(true);
  });

  it("exposes kind, display name, descriptors and normalization hooks", () => {
    expect(getKind(makeBookmark())).toBe("bookmark");
    expect(getKind(makeFolder())).toBe("folder");
    expect(getKind({ type: "unknown" })).toBe("opaque");
    expect(getKind({})).toBe("opaque");

    expect(getDisplayName({ root: "bookmarksMenuFolder", title: "menu" })).toBe("Bookmarks Menu");
    expect(getDisplayName({ root: "toolbarFolder", title: "toolbar" })).toBe("Bookmarks Toolbar");
    expect(getDisplayName({ root: "unfiledBookmarksFolder", title: "unfiled" })).toBe("Other Bookmarks");
    expect(getDisplayName({ root: "mobileFolder", title: "mobile" })).toBe("Mobile Bookmarks");
    expect(getDisplayName({ title: "Plain title" })).toBe("Plain title");
    expect(
      getDisplayName({ title: "Outer", raw: { title: "Nested" } }),
    ).toBe("Outer");
    expect(
      getFieldDescriptors("bookmark", {
        ...makeBookmark(),
        raw: { title: "Nested" },
        isBuiltinRoot: true,
      }).some((d) => d.key === "raw" && d.section === "extra"),
    ).toBe(true);
    expect(
      getFieldDescriptors("folder", { root: "tagsFolder", title: "Tags" }).find(
        (d) => d.key === "title",
      )?.editable,
    ).toBe(true);

    const bookmarkDescriptors = getFieldDescriptors("bookmark", makeBookmark({ tags: "a" }));
    expect(bookmarkDescriptors.find((d) => d.key === "title")?.editable).toBe(true);
    expect(bookmarkDescriptors.find((d) => d.key === "uri")?.editable).toBe(true);
    expect(bookmarkDescriptors.find((d) => d.key === "tags")?.editable).toBe(true);
    expect(bookmarkDescriptors.find((d) => d.key === "guid")?.editable).toBe(false);
    expect(bookmarkDescriptors.find((d) => d.key === "iconUri")?.editable).toBe(false);

    const builtinDescriptors = getFieldDescriptors("folder", {
      root: "bookmarksMenuFolder",
      title: "menu",
    });
    expect(builtinDescriptors.find((d) => d.key === "title")?.editable).toBe(false);
    expect(builtinDescriptors.find((d) => d.key === "uri")).toBeUndefined();

    const folderDescriptors = getFieldDescriptors("folder", makeFolder());
    expect(folderDescriptors.find((d) => d.key === "uri")).toBeUndefined();
    expect(folderDescriptors.find((d) => d.key === "tags")).toBeUndefined();
    expect(getFieldDescriptors("bookmark", { ...makeBookmark(), extraField: 1 }).some((d) => d.key === "extraField" && d.section === "extra")).toBe(true);

    const normalized = normalizeContainer({
      guid: "ffffffffffff",
      title: "F",
      index: 5,
      children: [
        { guid: "aaaaaaaaaaaa", title: "A", index: 9 },
        { guid: "bbbbbbbbbbbb", title: "B", index: 4, children: [] },
      ],
    });
    expect(normalized.index).toBe(0);
    expect(normalized.children).toEqual([
      { guid: "aaaaaaaaaaaa", title: "A", index: 0 },
      { guid: "bbbbbbbbbbbb", title: "B", index: 1 },
    ]);
  });

  it("touch clamps lastModified to >= dateAdded", () => {
    const node = makeBookmark({ dateAdded: 1000, lastModified: 1000 });
    const parent = makeFolder({ dateAdded: 2000, lastModified: 2000 });
    touch(node, [parent], 500);
    expect(node.lastModified).toBe(1000);
    expect(parent.lastModified).toBe(2000);
    touch(node, [parent], 5000);
    expect(node.lastModified).toBe(5000);
    expect(parent.lastModified).toBe(5000);
  });

  it("does not mislabel legacy tagsFolder as a built-in root in inspector descriptors", () => {
    const raw = makeFolder({ guid: "tagsfolder12", title: "Tags", root: "tagsFolder", id: 50 });
    const loaded = loadPlacesBackup(JSON.stringify({
      ...createValidPlacesDoc(),
      children: [
        ...(createValidPlacesDoc().children as unknown[]),
        { ...raw, index: 4 },
      ],
    }));
    expect(loaded.status).toBe("ok");
    if (loaded.status !== "ok") return;
    const view = describeNodeForInspector(loaded.document.nodes["tagsfolder12"]);
    expect(view.isBuiltinRoot).toBe(false);
    expect(view.showRoot).toBe(false);
    expect(view.titleValue).toBe("Tags");
    expect(view.kindLabel).toBe("Folder");
  });

  it("does not accept caller-supplied validation reports", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    bm.guid = "duplicateguid";
    // compile-time guarantee: ProjectionMeta has no validation field; runtime
    // extra properties are ignored and the raw tree is validated fresh.
    const raw = parseRaw(cloneJson(doc));
    expect(() => projectToDocument(raw, {} as never)).toThrow(ProjectionError);
  });

  it("fails closed at prescan for extreme nesting", () => {
    const depth = 20000;
    const text = "[".repeat(depth) + "1" + "]".repeat(depth);
    const result = loadPlacesBackup(text);
    expect(result.status).toBe("not-loadable");
    if (result.status === "not-loadable") {
      expect(result.stage).toBe("prescan");
      expect(result.prescan?.findings.some((f) => f.code === "depth-limit")).toBe(true);
    }
  });

  it("throws ProjectionError when projecting a document with errors", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    delete (menu.children as Record<string, unknown>[])[0].guid;
    const raw = parseRaw(doc);
    expect(() => projectToDocument(raw)).toThrow(ProjectionError);
    expect(validateCandidate(cloneJson(doc)).errors.length).toBeGreaterThan(0);
  });

  it("handles a 20k-node, depth-15 synthetic envelope", () => {
    const root = createValidPlacesDoc();
    const menu = findChild(root, "menu________")!;
    // Build a depth-15 chain (root=0, menu=1, ... deepest=15), then fill to
    // exactly 20,000 nodes with bookmarks under the deepest folder.
    let parent = menu;
    for (let i = 1; i <= 13; i += 1) {
      const child = makeFolder({
        guid: `chain${String(i).padStart(7, "0")}`,
        title: `Chain ${i}`,
        index: i === 1 ? 1 : 0,
        id: 2000 + i,
      });
      if (i === 1) {
        (parent.children as unknown[]).push(child);
      } else {
        parent.children = [child];
      }
      parent = child;
    }
    const children: Record<string, unknown>[] = [];
    // 1 root + 4 built-ins + 4 initial bookmarks + 13 chain folders = 22.
    const remaining = 20000 - 22;
    for (let i = 0; i < remaining; i += 1) {
      children.push(
        makeBookmark({
          guid: `b${String(i).padStart(11, "0")}`,
          title: `B${i}`,
          uri: `https://example.com/${i}`,
          index: i,
          id: 5000 + i,
        }),
      );
    }
    parent.children = children;
    const text = JSON.stringify(root);
    const started = performance.now();
    const result = loadPlacesBackup(text);
    expect(result.status).toBe("ok");
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(5000);
    if (result.status !== "ok") return;
    expect(Object.keys(result.document.nodes)).toHaveLength(20000);
    expect(result.validation.warnings.some((w) => w.code === "deep-tree")).toBe(false);
    expect(result.validation.warnings.some((w) => w.code === "large-document")).toBe(false);
  });
});
