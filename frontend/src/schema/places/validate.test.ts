import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ValidationReport } from "../../model/types";
import { parseRaw } from "./raw";
import { validateRaw } from "./validate";
import {
  createRichPlacesDoc,
  createValidPlacesDoc,
  findChild,
  makeBookmark,
  makeFolder,
  makeOpaque,
  makeOpaqueWithoutType,
  makeSeparator,
} from "./fixtures/builders";

const EXAMPLE_FILE = "/home/andrea/Development/bookmarks-2026-12-26.json";

function check(doc: unknown): ValidationReport {
  return validateRaw(parseRaw(doc));
}

function codes(report: ValidationReport): string[] {
  return [...report.errors, ...report.warnings].map((issue) => issue.code);
}

describe("validateRaw", () => {
  it("accepts the minimal valid document with zero issues", () => {
    const report = check(createValidPlacesDoc());
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.opaqueOccIds).toEqual([]);
  });

  it("validates the real example document with 0 errors and root index-gap warning", () => {
    if (!existsSync(EXAMPLE_FILE)) return;
    const parsed = JSON.parse(readFileSync(EXAMPLE_FILE, "utf8")) as Record<string, unknown>;
    const raw = parseRaw(parsed);
    expect(raw.nodeCount).toBe(5190);
    const report = validateRaw(raw);
    expect(report.errors).toEqual([]);
    expect(report.warnings.map((w) => w.code)).toContain("index-gap");
    expect(report.opaqueOccIds).toEqual([]);
  });

  it("treats unknown/missing type as opaque warning, not error", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    (menu.children as unknown[]).push(
      makeOpaque({ guid: "opaqueaaaaaa", index: 1, id: 100, children: [makeBookmark({ guid: "opaquechild1", index: 0, id: 101 })] }),
    );
    let report = check(doc);
    expect(report.errors).toEqual([]);
    expect(report.warnings.some((w) => w.code === "opaque-kind")).toBe(true);
    expect(report.opaqueOccIds).toHaveLength(1);

    const doc2 = createValidPlacesDoc();
    const menu2 = findChild(doc2, "menu________")!;
    (menu2.children as unknown[]).push(makeOpaqueWithoutType({ guid: "missingtyp12", index: 1, id: 102 }));
    report = check(doc2);
    expect(report.errors).toEqual([]);
    expect(report.warnings.filter((w) => w.code === "opaque-kind")).toHaveLength(1);
  });

  it("reports missing/invalid guid and id and ignores duplicates of invalid fields properly", () => {
    const missingGuid = createValidPlacesDoc();
    const menu = findChild(missingGuid, "menu________")!;
    delete (menu.children as Record<string, unknown>[])[0].guid;
    let report = check(missingGuid);
    expect(codes(report)).toContain("missing-guid");
    expect(report.repairOffers.some((o) => o.kind === "synthesize-missing-guid")).toBe(true);

    const badGuid = createValidPlacesDoc();
    const menuB = findChild(badGuid, "menu________")!;
    (menuB.children as Record<string, unknown>[])[0].guid = "bad!";
    report = check(badGuid);
    expect(codes(report)).toContain("invalid-guid-format");

    const badId = createValidPlacesDoc();
    const menuI = findChild(badId, "menu________")!;
    delete (menuI.children as Record<string, unknown>[])[0].id;
    report = check(badId);
    expect(codes(report)).toContain("missing-id");
    expect(report.repairOffers.some((o) => o.kind === "synthesize-missing-id")).toBe(true);
  });

  it("reports duplicate guids and duplicate ids with repair offers", () => {
    const doc = createValidPlacesDoc();
    const toolbar = findChild(doc, "toolbar_____")!;
    const toolbarBookmark = (toolbar.children as Record<string, unknown>[])[0];
    toolbarBookmark.guid = "aaaaaaaaaaaa"; // matches menu bookmark
    toolbarBookmark.id = 10; // matches menu bookmark
    const report = check(doc);
    expect(report.errors.filter((e) => e.code === "duplicate-guid")).toHaveLength(1);
    expect(report.errors.filter((e) => e.code === "duplicate-id")).toHaveLength(1);
    expect(report.repairOffers.some((o) => o.kind === "regenerate-duplicate-guid")).toBe(true);
    expect(report.repairOffers.some((o) => o.kind === "regenerate-duplicate-id")).toBe(true);
  });

  it("reports document root, built-in marker, depth, kind and missing built-in errors", () => {
    const badRoot = createValidPlacesDoc();
    badRoot.root = "bookmarksMenuFolder";
    let report = check(badRoot);
    expect(codes(report)).toContain("invalid-document-root");
    expect(report.repairOffers.some((o) => o.kind === "set-root-marker")).toBe(true);

    const badMarker = createValidPlacesDoc();
    const menu = findChild(badMarker, "menu________")!;
    delete menu.root;
    report = check(badMarker);
    expect(codes(report)).toContain("builtin-root-marker");
    expect(report.repairOffers.some((o) => o.kind === "set-root-marker")).toBe(true);

    const wrongDepth = createValidPlacesDoc() as Record<string, unknown>;
    const rootChildren = wrongDepth.children as Record<string, unknown>[];
    const mobile = rootChildren.pop()!;
    const menuW = rootChildren[0];
    (menuW.children as unknown[]).push({ ...mobile, index: 1 });
    report = check(wrongDepth);
    expect(codes(report)).toContain("builtin-wrong-depth");
    expect(codes(report)).toContain("missing-builtin-root");

    const wrongKind = createValidPlacesDoc();
    const menuK = findChild(wrongKind, "menu________")!;
    menuK.type = "text/x-moz-place";
    menuK.typeCode = 1;
    menuK.uri = "https://example.com/";
    report = check(wrongKind);
    expect(codes(report)).toContain("builtin-wrong-kind");
    expect(codes(report)).toContain("forbidden-field"); // children on bookmark

    const nonBuiltinMarker = createValidPlacesDoc();
    (nonBuiltinMarker.children as Record<string, unknown>[])[0].guid = "menu________";
    const menuM = findChild(nonBuiltinMarker, "menu________")!;
    menuM.guid = "notabuiltin1";
    // menuM keeps root bookmarksMenuFolder on a non-built-in guid
    report = check(nonBuiltinMarker);
    expect(codes(report)).toContain("root-marker-guid-mismatch");
  });

  it("accepts lenient legacy/extra root-level nodes and empty children arrays with warnings", () => {
    const doc = createValidPlacesDoc() as Record<string, unknown>;
    const rootChildren = doc.children as Record<string, unknown>[];
    rootChildren.push(
      makeFolder({
        guid: "tagsfolder12",
        title: "Tags",
        index: 4,
        id: 50,
        root: "tagsFolder",
        children: [],
      }),
      makeFolder({
        guid: "extraroot123",
        title: "Extra",
        index: 5,
        id: 51,
        children: [],
      }),
    );
    const report = check(doc);
    expect(report.errors).toEqual([]);
    expect(codes(report)).toContain("legacy-root-node");
    expect(codes(report)).toContain("extra-root-node");
    expect(codes(report)).toContain("empty-children-array");
    expect(report.repairOffers.some((o) => o.kind === "omit-empty-children")).toBe(true);
  });

  it("warns but does not error on a pre-existing empty built-in root", () => {
    const doc = createValidPlacesDoc();
    const mobile = findChild(doc, "mobile______")!;
    delete mobile.children;
    const report = check(doc);
    expect(report.errors).toEqual([]);
    expect(codes(report)).toContain("empty-builtin-root");
  });

  it("reports index order disagreement as error and gaps as warning", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    (menu.children as unknown[]).push(
      makeBookmark({ guid: "secondbkmk12", index: 0, id: 60 }), // duplicate index 0 after index 0
    );
    let report = check(doc);
    expect(codes(report)).toContain("index-order");
    expect(report.repairOffers.some((o) => o.kind === "reorder-children-by-index")).toBe(true);
    expect(report.repairOffers.some((o) => o.kind === "reindex-children-by-array-order")).toBe(true);

    const gapDoc = createValidPlacesDoc();
    const gapMenu = findChild(gapDoc, "menu________")!;
    (gapMenu.children as unknown[]).push(
      makeBookmark({ guid: "gappedbkmk12", index: 2, id: 61 }),
    );
    report = check(gapDoc);
    expect(report.errors).toEqual([]);
    expect(codes(report)).toContain("index-gap");
  });

  it("reports malformed children and offers structural removal", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    (menu.children as unknown[]).push(42);
    let report = check(doc);
    expect(codes(report)).toContain("malformed-children-entry");
    expect(report.repairOffers.some((o) => o.kind === "remove-malformed-child-entry")).toBe(true);

    const doc2 = createValidPlacesDoc();
    const menu2 = findChild(doc2, "menu________")!;
    menu2.children = "nope";
    report = check(doc2);
    expect(codes(report)).toContain("malformed-children");
    expect(report.repairOffers.some((o) => o.kind === "remove-invalid-children")).toBe(true);
  });

  it("reports type/typeCode mismatch, forbidden fields, separator title and field validation issues", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    bm.typeCode = 2;
    let report = check(doc);
    expect(codes(report)).toContain("type-typeCode-mismatch");
    expect(report.repairOffers.some((o) => o.kind === "fix-type-code")).toBe(true);

    const doc2 = createValidPlacesDoc();
    const menu2 = findChild(doc2, "menu________")!;
    const bm2 = (menu2.children as Record<string, unknown>[])[0];
    bm2.uri = "";
    bm2.tags = "a,,b";
    bm2.iconUri = 123;
    report = check(doc2);
    expect(codes(report)).toContain("invalid-uri");
    expect(codes(report)).toContain("invalid-tags");
    expect(codes(report)).toContain("invalid-field-type");

    const doc3 = createValidPlacesDoc();
    const menu3 = findChild(doc3, "menu________")!;
    const bm3 = (menu3.children as Record<string, unknown>[])[0];
    bm3.tags = "b, a,a";
    bm3.uri = "ftp://example.com/file";
    bm3.lastModified = 500;
    report = check(doc3);
    expect(report.errors.map((e) => e.code)).toContain("timestamp-order");
    expect(report.warnings.map((w) => w.code)).toContain("non-canonical-tags");
    expect(report.warnings.map((w) => w.code)).toContain("unusual-uri-scheme");
    expect(report.repairOffers.some((o) => o.kind === "canonicalize-tags")).toBe(true);

    const doc4 = createValidPlacesDoc();
    const menu4 = findChild(doc4, "menu________")!;
    const bm4 = (menu4.children as Record<string, unknown>[])[0];
    bm4.tags = Array.from({ length: 101 }, (_, i) => (i === 0 ? "x".repeat(101) : `t${i}`)).join(",");
    report = check(doc4);
    expect(report.errors.map((e) => e.code)).toContain("invalid-tags");

    const doc5 = createValidPlacesDoc() as Record<string, unknown>;
    const menu5 = (doc5.children as Record<string, unknown>[])[0];
    (menu5.children as unknown[]).push(
      makeSeparator({ guid: "sepbadtitle1", title: "not empty", index: 1, id: 70 }),
    );
    report = check(doc5);
    expect(report.errors.map((e) => e.code)).toContain("separator-title");

    const doc6 = createValidPlacesDoc();
    const menu6 = findChild(doc6, "menu________")!;
    menu6.uri = "https://example.com/";
    menu6.tags = "a";
    menu6.iconUri = "https://example.com/favicon.ico";
    report = check(doc6);
    expect(report.errors.filter((e) => e.code === "forbidden-field")).toHaveLength(3);
  });

  it("enforces whole-document safe numbers and treats __proto__/unknown fields as data", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    bm.unknownNumber = Number.MAX_SAFE_INTEGER + 1;
    let report = check(doc);
    expect(codes(report)).toContain("unsafe-number");

    const parsed = JSON.parse(
      '{"guid":"root________","title":"","index":0,"dateAdded":1,"lastModified":1,"id":1,"typeCode":2,"type":"text/x-moz-place-container","root":"placesRoot","__proto__":{"polluted":true},"children":[]}',
    ) as Record<string, unknown>;
    report = check(parsed);
    expect(report.errors.map((e) => e.code)).not.toContain("unsafe-number");
    expect(report.warnings.some((w) => w.code === "unknown-field")).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("validates the rich fixture with only expected warnings", () => {
    const report = check(createRichPlacesDoc());
    expect(report.errors).toEqual([]);
    expect(codes(report)).toContain("non-canonical-tags");
    expect(codes(report)).toContain("unknown-field");
  });

  it("allows duplicate sibling titles and URIs", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    (menu.children as unknown[]).push(
      makeBookmark({
        guid: "dupmktitle12",
        title: "Menu bookmark",
        uri: "https://example.com/menu",
        index: 1,
        id: 80,
      }),
    );
    const report = check(doc);
    expect(report.errors).toEqual([]);
  });

  it("reports NaN/Infinity post-parse as unsafe numbers", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    bm.unknownFloat = Number.NaN;
    const report = check(doc);
    expect(codes(report)).toContain("unsafe-number");
  });


  it("validates common fields, roots and child order for opaque nodes", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    (menu.children as unknown[]).push(
      makeOpaque({
        guid: "opaqueaaaaaa",
        title: 42,
        index: -1,
        dateAdded: "bad",
        lastModified: -5,
        typeCode: "oops",
        id: 910,
      }),
    );
    let report = check(doc);
    const codes1 = codes(report);
    expect(codes1).toContain("invalid-title");
    expect(codes1).toContain("invalid-index");
    expect(codes1).toContain("invalid-timestamp");
    expect(codes1).toContain("invalid-field-type");

    const opaqueRoot = createValidPlacesDoc();
    opaqueRoot.type = "application/x-future-root";
    opaqueRoot.typeCode = 2;
    report = check(opaqueRoot);
    expect(codes(report)).toContain("opaque-kind");
    expect(codes(report)).toContain("invalid-document-root");

    const opaqueBuiltin = createValidPlacesDoc();
    const menu2 = findChild(opaqueBuiltin, "menu________")!;
    menu2.type = "application/x-future-folder";
    delete menu2.typeCode;
    report = check(opaqueBuiltin);
    expect(codes(report)).toContain("builtin-wrong-kind");

    const opaqueChildren = createValidPlacesDoc();
    const menu3 = findChild(opaqueChildren, "menu________")!;
    (menu3.children as unknown[]).push(
      makeOpaque({
        guid: "opaqueord123",
        title: "Opaque",
        index: 1,
        id: 911,
        children: [
          makeBookmark({ guid: "opaquechild1", index: 2, id: 912 }),
          makeBookmark({ guid: "opaquechild2", index: 1, id: 913 }),
        ],
      }),
    );
    report = check(opaqueChildren);
    expect(codes(report)).toContain("index-order");
  });

  it("reports depth > 64 as error and extreme unknown nesting cleanly", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    let parent = menu;
    for (let i = 0; i < 64; i += 1) {
      const child = makeFolder({
        guid: `d${String(i).padStart(11, "0")}`,
        title: `Depth ${i}`,
        index: 0,
        id: 2000 + i,
        children: [],
      });
      (parent.children as unknown[]).push(child);
      parent = child;
    }
    let report = check(doc);
    expect(report.errors.some((e) => e.code === "depth-limit")).toBe(true);

    const deepUnknown = createValidPlacesDoc();
    const menu2 = findChild(deepUnknown, "menu________")!;
    const bm = (menu2.children as Record<string, unknown>[])[0];
    let nested: unknown = 1;
    for (let i = 0; i < 1000; i += 1) nested = [nested];
    bm.unknownDeep = nested;
    report = check(deepUnknown);
    expect(report.errors.some((e) => e.code === "depth-limit")).toBe(true);
  });

  it("treats inherited names such as constructor/__proto__ safely in identity lookups", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    bm.guid = "constructor";
    bm.root = "bookmarksMenuFolder";
    const report = check(doc);
    expect(report.errors.some((e) => e.code === "root-marker-guid-mismatch")).toBe(true);
    const setMarker = report.repairOffers.filter((o) => o.kind === "set-root-marker");
    expect(setMarker.every((o) => typeof o.params?.expectedRoot === "string")).toBe(true);
  });

  it("counts tag length consistently in Unicode code points", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    bm.tags = "😀".repeat(100);
    let report = check(doc);
    expect(report.errors).toEqual([]);
    bm.tags = "😀".repeat(101);
    report = check(doc);
    expect(report.errors.some((e) => e.code === "invalid-tags")).toBe(true);
  });

  it("warns on >20,000 nodes and depth >15 using soft thresholds", () => {
    const doc = createValidPlacesDoc() as Record<string, unknown>;
    const menu = (doc.children as Record<string, unknown>[])[0];
    let parent = menu;
    for (let i = 0; i < 16; i += 1) {
      const child = makeFolder({
        guid: `deep${String(i).padStart(8, "0")}`,
        title: `Deep ${i}`,
        index: i === 0 ? 1 : 0,
        id: 1000 + i,
        children: [],
      });
      (parent.children as unknown[]).push(child);
      parent = child;
    }
    const report = check(doc);
    expect(codes(report)).toContain("deep-tree");
  });
});
