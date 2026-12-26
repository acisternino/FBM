import { describe, expect, it } from "vitest";
import type { RepairKind } from "../../model/types";
import { applyRawFieldEdit, applyRepair } from "./repair";
import { parseRaw } from "./raw";
import { validateRaw } from "./validate";
import { createOperationEnv } from "./identity";
import { projectToDocument } from "./adapter";
import {
  createValidPlacesDoc,
  findChild,
  makeBookmark,
  makeFolder,
  makeOpaque,
  makeSeparator,
} from "./fixtures/builders";

function makeEnv(nextId = 100) {
  let guidCounter = 0;
  return createOperationEnv({
    now: () => 5000,
    nextId,
    guidGenerator: () => `g${String((guidCounter += 1)).padStart(11, "0")}`,
  });
}

function offerFor(report: ReturnType<typeof validateRaw>, kind: RepairKind) {
  const offer = report.repairOffers.find((candidate) => candidate.kind === kind);
  if (!offer) throw new Error(`missing repair offer ${kind}`);
  return offer;
}

describe("repair planner and actions", () => {
  it("does not mutate the input document during validation or repair", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    delete (menu.children as Record<string, unknown>[])[0].guid;
    const before = JSON.stringify(doc);
    const raw = parseRaw(doc);
    const report = validateRaw(raw);
    const offer = offerFor(report, "synthesize-missing-guid");
    const result = applyRepair(raw, offer, makeEnv());
    expect(JSON.stringify(doc)).toBe(before);
    expect(result.raw.root).not.toBe(raw.root);
    expect(result.validation.errors).toEqual([]);
  });

  it("synthesizes missing guid and id", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    delete bm.guid;
    delete bm.id;
    let raw = parseRaw(doc);
    let report = validateRaw(raw);
    expect(report.errors.map((e) => e.code)).toEqual(["missing-guid", "missing-id"]);

    const guidResult = applyRepair(raw, offerFor(report, "synthesize-missing-guid"), makeEnv());
    expect(guidResult.validation.errors.map((e) => e.code)).toEqual(["missing-id"]);
    raw = guidResult.raw;
    report = guidResult.validation;
    expect(report.errors).toHaveLength(1);
    const repairedNode = raw.order
      .map((id) => raw.occurrences[id].object)
      .find((o) => o.title === "Menu bookmark")!;
    expect(typeof repairedNode.guid).toBe("string");
    expect((repairedNode.guid as string).length).toBe(12);

    const idResult = applyRepair(raw, offerFor(report, "synthesize-missing-id"), makeEnv());
    expect(idResult.validation.errors).toEqual([]);
    const nodeAfter = idResult.raw.order
      .map((id) => idResult.raw.occurrences[id].object)
      .find((o) => o.title === "Menu bookmark")!;
    expect(nodeAfter.id).toBe(100);
  });

  it("regenerates later duplicate guids and ids, leaving the first occurrence intact", () => {
    const doc = createValidPlacesDoc();
    const toolbar = findChild(doc, "toolbar_____")!;
    const duplicate = (toolbar.children as Record<string, unknown>[])[0];
    duplicate.guid = "aaaaaaaaaaaa";
    duplicate.id = 10;
    let raw = parseRaw(doc);
    let report = validateRaw(raw);
    expect(report.errors.filter((e) => e.code === "duplicate-guid")).toHaveLength(1);
    expect(report.errors.filter((e) => e.code === "duplicate-id")).toHaveLength(1);

    const firstGuid = applyRepair(raw, offerFor(report, "regenerate-duplicate-guid"), makeEnv());
    expect(firstGuid.validation.errors.map((e) => e.code)).toEqual(["duplicate-id"]);
    const objects = firstGuid.raw.order.map((id) => firstGuid.raw.occurrences[id].object);
    const menuBookmark = objects.find((o) => o.title === "Menu bookmark")!;
    const toolbarBookmark = objects.find((o) => o.title === "Toolbar bookmark")!;
    expect(menuBookmark.guid).toBe("aaaaaaaaaaaa");
    expect(toolbarBookmark.guid).not.toBe("aaaaaaaaaaaa");
    expect((toolbarBookmark.guid as string).length).toBe(12);

    raw = firstGuid.raw;
    report = firstGuid.validation;
    const idResult = applyRepair(raw, offerFor(report, "regenerate-duplicate-id"), makeEnv());
    expect(idResult.validation.errors).toEqual([]);
    const after = idResult.raw.order.map((id) => idResult.raw.occurrences[id].object);
    expect(after.find((o) => o.title === "Menu bookmark")!.id).toBe(10);
    expect(after.find((o) => o.title === "Toolbar bookmark")!.id).not.toBe(10);
  });

  it("fixes typeCode from type and sets built-in root markers", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    bm.typeCode = 2;
    delete menu.root;
    let raw = parseRaw(doc);
    let report = validateRaw(raw);
    const fixedCode = applyRepair(raw, offerFor(report, "fix-type-code"), makeEnv());
    expect(fixedCode.raw.order.map((id) => fixedCode.raw.occurrences[id].object).find((o) => o.title === "Menu bookmark")!.typeCode).toBe(1);
    raw = fixedCode.raw;
    report = fixedCode.validation;
    expect(report.errors.map((e) => e.code)).toEqual(["builtin-root-marker"]);

    const fixedMarker = applyRepair(raw, offerFor(report, "set-root-marker"), makeEnv());
    expect(fixedMarker.validation.errors).toEqual([]);
    expect(fixedMarker.raw.order.map((id) => fixedMarker.raw.occurrences[id].object).find((o) => o.title === "menu")!.root).toBe(
      "bookmarksMenuFolder",
    );

    const badRoot = createValidPlacesDoc();
    badRoot.root = "toolbarFolder";
    const rootResult = applyRepair(
      parseRaw(badRoot),
      offerFor(validateRaw(parseRaw(badRoot)), "set-root-marker"),
      makeEnv(),
    );
    expect(rootResult.validation.errors).toEqual([]);
    expect(rootResult.raw.root.root).toBe("placesRoot");
  });

  it("omits empty children arrays and removes malformed child entries / invalid children", () => {
    const emptyDoc = createValidPlacesDoc();
    const mobile = findChild(emptyDoc, "mobile______")!;
    mobile.children = [];
    let raw = parseRaw(emptyDoc);
    let report = validateRaw(raw);
    const omitted = applyRepair(raw, offerFor(report, "omit-empty-children"), makeEnv());
    const mobileAfter = omitted.raw.order
      .map((id) => omitted.raw.occurrences[id].object)
      .find((o) => o.guid === "mobile______")!;
    expect(mobileAfter.children).toBeUndefined();

    const malformedDoc = createValidPlacesDoc();
    const menu = findChild(malformedDoc, "menu________")!;
    (menu.children as unknown[]).push(42);
    raw = parseRaw(malformedDoc);
    report = validateRaw(raw);
    expect(report.errors.map((e) => e.code)).toContain("malformed-children-entry");
    const cleaned = applyRepair(raw, offerFor(report, "remove-malformed-child-entry"), makeEnv());
    expect(cleaned.validation.errors).toEqual([]);
    const menuAfter = cleaned.raw.order
      .map((id) => cleaned.raw.occurrences[id].object)
      .find((o) => o.guid === "menu________")!;
    expect(menuAfter.children).toHaveLength(1);

    const nonArrayDoc = createValidPlacesDoc();
    const menu2 = findChild(nonArrayDoc, "menu________")!;
    menu2.children = "nope";
    raw = parseRaw(nonArrayDoc);
    report = validateRaw(raw);
    const removed = applyRepair(raw, offerFor(report, "remove-invalid-children"), makeEnv());
    expect(removed.validation.errors).toEqual([]);
    const menu2After = removed.raw.order
      .map((id) => removed.raw.occurrences[id].object)
      .find((o) => o.guid === "menu________")!;
    expect(menu2After.children).toBeUndefined();
  });

  it("reorders children by index or re-indexes them by array order", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    menu.children = [
      makeBookmark({ guid: "firstbkmk123", title: "A", index: 2, id: 60 }),
      makeBookmark({ guid: "secondbkmk12", title: "B", index: 1, id: 61 }),
    ];
    const raw = parseRaw(doc);
    const report = validateRaw(raw);
    expect(report.errors.map((e) => e.code)).toContain("index-order");

    const reordered = applyRepair(raw, offerFor(report, "reorder-children-by-index"), makeEnv());
    expect(reordered.validation.errors).toEqual([]);
    const menuChildren = reordered.raw.order
      .map((id) => reordered.raw.occurrences[id].object)
      .find((o) => o.guid === "menu________")!.children as Record<string, unknown>[];
    expect(menuChildren.map((c) => c.title)).toEqual(["B", "A"]);
    expect(menuChildren.map((c) => c.index)).toEqual([1, 2]);

    const reindexed = applyRepair(raw, offerFor(report, "reindex-children-by-array-order"), makeEnv());
    expect(reindexed.validation.errors).toEqual([]);
    expect(reindexed.validation.warnings.filter((w) => w.code === "index-gap")).toEqual([]);
    const menuChildren2 = reindexed.raw.order
      .map((id) => reindexed.raw.occurrences[id].object)
      .find((o) => o.guid === "menu________")!.children as Record<string, unknown>[];
    expect(menuChildren2.map((c) => c.title)).toEqual(["A", "B"]);
    expect(menuChildren2.map((c) => c.index)).toEqual([0, 1]);
  });

  it("canonicalizes tags", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    bm.tags = "b, a,a";
    const raw = parseRaw(doc);
    const report = validateRaw(raw);
    expect(report.errors).toEqual([]);
    expect(report.warnings.map((w) => w.code)).toContain("non-canonical-tags");
    const result = applyRepair(raw, offerFor(report, "canonicalize-tags"), makeEnv());
    expect(result.validation.errors).toEqual([]);
    expect(result.validation.warnings.map((w) => w.code)).not.toContain("non-canonical-tags");
    const node = result.raw.order
      .map((id) => result.raw.occurrences[id].object)
      .find((o) => o.guid === "aaaaaaaaaaaa")!;
    expect(node.tags).toBe("a,b");
  });

  it("applies targeted repair field edits and re-validates", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    bm.uri = "not a uri";
    bm.tags = "bad,,tags";
    const raw = parseRaw(doc);
    const report = validateRaw(raw);
    expect(report.errors.map((e) => e.code)).toEqual(
      expect.arrayContaining(["invalid-uri", "invalid-tags"]),
    );
    const occ = raw.order.map((id) => raw.occurrences[id]).find((o) => o.object.guid === "aaaaaaaaaaaa")!;
    const uriFixed = applyRawFieldEdit(raw, occ.occId, "uri", "https://fixed.example/");
    expect(uriFixed.validation.errors.map((e) => e.code)).toEqual(["invalid-tags"]);
    const occ2 = uriFixed.raw.order.map((id) => uriFixed.raw.occurrences[id]).find((o) => o.object.guid === "aaaaaaaaaaaa")!;
    const tagsFixed = applyRawFieldEdit(uriFixed.raw, occ2.occId, "tags", undefined);
    expect(tagsFixed.validation.errors).toEqual([]);
    const finalNode = tagsFixed.raw.order
      .map((id) => tagsFixed.raw.occurrences[id].object)
      .find((o) => o.guid === "aaaaaaaaaaaa")!;
    expect(finalNode.uri).toBe("https://fixed.example/");
    expect(finalNode.tags).toBeUndefined();
  });

  it("allows projection after all errors are explicitly repaired", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    bm.typeCode = 2;
    delete bm.guid;
    let raw = parseRaw(doc);
    let report = validateRaw(raw);
    while (report.errors.length > 0) {
      const offer = report.repairOffers[0];
      if (!offer) throw new Error("no repairable offer left");
      const result = applyRepair(raw, offer, makeEnv());
      raw = result.raw;
      report = result.validation;
    }
    const projected = projectToDocument(raw);
    expect(projected.rootId).toBe("root________");
    expect(Object.keys(projected.nodes)).toHaveLength(9);
  });

  it("enforces read-only/locked/kind guards in targeted raw field edits", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    (menu.children as unknown[]).push(
      makeFolder({ guid: "folderAaaaaa", title: "Folder A", index: 1, id: 920 }),
      makeOpaque({ guid: "opaqueaaaaaa", title: "Opaque", index: 2, id: 921 }),
      makeSeparator({ guid: "separator111", title: "", index: 3, id: 922 }),
    );
    (doc.children as unknown[]).push(
      makeFolder({
        guid: "tagsfolder12",
        title: "Tags",
        index: 4,
        id: 923,
        root: "tagsFolder",
        children: [makeBookmark({ guid: "extrabm11111", index: 0, id: 924 })],
      }),
    );
    const raw = parseRaw(doc);
    const occFor = (guid: string) =>
      raw.order.map((id) => raw.occurrences[id]).find((o) => o.object.guid === guid)!;

    expect(() => applyRawFieldEdit(raw, occFor("menu________").occId, "title", "x")).toThrow(/read-only/i);
    expect(() => applyRawFieldEdit(raw, occFor("root________").occId, "title", "x")).toThrow(/read-only/i);
    expect(() => applyRawFieldEdit(raw, occFor("tagsfolder12").occId, "title", "x")).toThrow(/read-only/i);
    expect(() => applyRawFieldEdit(raw, occFor("extrabm11111").occId, "title", "x")).toThrow(/read-only/i);
    expect(() => applyRawFieldEdit(raw, occFor("opaqueaaaaaa").occId, "title", "x")).toThrow(/opaque/i);
    expect(() => applyRawFieldEdit(raw, occFor("separator111").occId, "title", "x")).toThrow(/separator/i);
    expect(() => applyRawFieldEdit(raw, occFor("folderAaaaaa").occId, "uri", "https://example.com/")).toThrow(/bookmark/i);
    expect(() => applyRawFieldEdit(raw, occFor("folderAaaaaa").occId, "tags", "a")).toThrow(/bookmark/i);

    const fixed = applyRawFieldEdit(raw, occFor("aaaaaaaaaaaa").occId, "title", "Fixed");
    expect(fixed.validation.errors).toEqual([]);
    const fixedNode = fixed.raw.order
      .map((id) => fixed.raw.occurrences[id].object)
      .find((o) => o.guid === "aaaaaaaaaaaa")!;
    expect(fixedNode.title).toBe("Fixed");
  });

  it("restores a missing built-in guid only when unambiguous", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    delete menu.guid;
    let raw = parseRaw(doc);
    let report = validateRaw(raw);
    const menuOcc = raw.order.map((id) => raw.occurrences[id]).find((o) => o.object === menu)!;
    const offer = report.repairOffers.find(
      (o) => o.kind === "synthesize-missing-guid" && o.occId === menuOcc.occId,
    );
    expect(offer).toBeDefined();
    expect(offer?.params?.fixedGuid).toBe("menu________");
    const result = applyRepair(raw, offer!, makeEnv());
    expect(result.validation.errors).toEqual([]);
    expect(result.raw.root.children && (result.raw.root.children as Record<string, unknown>[])[0].guid).toBe("menu________");

    // Ambiguous case: another occurrence already owns the fixed guid.
    const conflictDoc = createValidPlacesDoc();
    const menu2 = findChild(conflictDoc, "menu________")!;
    delete menu2.guid;
    (menu2.children as unknown[]).push(
      makeBookmark({ guid: "menu________", title: "Squatter", uri: "https://example.com/s", index: 9, id: 925 }),
    );
    raw = parseRaw(conflictDoc);
    report = validateRaw(raw);
    const conflictOcc = raw.order.map((id) => raw.occurrences[id]).find((o) => o.object === menu2)!;
    const offers = report.repairOffers.filter(
      (o) => o.kind === "synthesize-missing-guid" && o.occId === conflictOcc.occId,
    );
    expect(offers).toHaveLength(0);
  });

  it("fails cleanly when no safe numeric id remains for repair", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bookmark = (menu.children as Record<string, unknown>[])[0];
    delete bookmark.id;
    const toolbar = findChild(doc, "toolbar_____")!;
    (toolbar.children as Record<string, unknown>[])[0].id = Number.MAX_SAFE_INTEGER;
    const raw = parseRaw(doc);
    const report = validateRaw(raw);
    const offer = offerFor(report, "synthesize-missing-id");
    expect(() => applyRepair(raw, offer, makeEnv())).toThrow(/No safe numeric id/i);
    expect(raw.order.some((id) => raw.occurrences[id].object.id === Number.MAX_SAFE_INTEGER + 1)).toBe(false);
  });

  it("never produces function/inherited values for special guids in repair offers", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bookmark = (menu.children as Record<string, unknown>[])[0];
    bookmark.guid = "constructor";
    const raw = parseRaw(doc);
    const report = validateRaw(raw);
    for (const offer of report.repairOffers) {
      if (offer.params?.expectedRoot !== undefined) {
        expect(typeof offer.params.expectedRoot).toBe("string");
      }
    }
  });
})
