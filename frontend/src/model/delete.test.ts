import { describe, expect, it } from "vitest";
import type { DocumentState, NodeId, PaneState } from "./types";
import { loadPlacesBackup } from "../schema/places/adapter";
import {
  makeBookmark,
  makeFolder,
  makeOpaque,
  makeSeparator,
} from "../schema/places/fixtures/builders";
import {
  DELETE_CONFIRM_THRESHOLD,
  planDelete,
  resolveDeleteTargets,
} from "./delete";

function loadDeleteDoc(): DocumentState {
  const folderA = makeFolder({
    guid: "folderAaaaaa",
    title: "Folder A",
    index: 0,
    id: 100,
    children: [
      makeBookmark({
        guid: "bookmarkA111",
        title: "A",
        uri: "https://example.com/a",
        index: 0,
        id: 101,
      }),
      makeSeparator({ guid: "separator111", index: 1, id: 102 }),
      makeOpaque({
        guid: "opaqueaaaaaa",
        title: "Opaque",
        index: 2,
        id: 103,
        children: [
          makeBookmark({
            guid: "opaquechild1",
            title: "Opaque child",
            uri: "https://example.com/opaque-child",
            index: 0,
            id: 104,
          }),
          makeBookmark({
            guid: "insideRef001",
            title: "Removed referrer",
            uri: "place:parent=folderAaaaaa",
            index: 1,
            id: 105,
          }),
        ],
      }),
    ],
  });
  const folderB = makeFolder({
    guid: "folderBbbbbb",
    title: "Folder B",
    index: 1,
    id: 106,
    children: [
      makeBookmark({
        guid: "bookmarkB222",
        title: "B",
        uri: "https://example.com/b",
        index: 0,
        id: 107,
      }),
    ],
  });
  const menu = makeFolder({
    guid: "menu________",
    title: "menu",
    index: 0,
    id: 2,
    root: "bookmarksMenuFolder",
    children: [
      folderA,
      folderB,
      makeBookmark({
        guid: "bookmark1111",
        title: "Menu bookmark",
        uri: "https://example.com/menu",
        index: 2,
        id: 108,
      }),
      makeSeparator({ guid: "separator222", index: 3, id: 109 }),
      makeBookmark({
        guid: "referrer0001",
        title: "Two references",
        uri: "place:parent=folderAaaaaa&parent=bookmarkA111&queryType=1",
        index: 4,
        id: 110,
      }),
      makeBookmark({
        guid: "unknownonly1",
        title: "Unknown field only",
        uri: "https://example.com/unknown",
        unknownField: { uri: "place:parent=folderAaaaaa" },
        index: 5,
        id: 111,
      }),
      makeBookmark({
        guid: "nonmatch0001",
        title: "Non-match",
        uri: "place:Parent=folderAaaaaa&parent=AAAAAAAAAAAA",
        index: 6,
        id: 112,
      }),
    ],
  });
  const toolbar = makeFolder({
    guid: "toolbar_____",
    title: "toolbar",
    index: 1,
    id: 3,
    root: "toolbarFolder",
    children: [
      makeBookmark({
        guid: "toolbarbm111",
        title: "Toolbar one",
        uri: "https://example.com/toolbar-1",
        index: 0,
        id: 113,
      }),
      makeBookmark({
        guid: "toolbarbm222",
        title: "Toolbar two",
        uri: "https://example.com/toolbar-2",
        index: 1,
        id: 114,
      }),
      makeBookmark({
        guid: "referrer0002",
        title: "Toolbar referrer",
        uri: "PLACE:?x=1&parent=folderBbbbbb",
        index: 2,
        id: 115,
      }),
    ],
  });
  const unfiled = makeFolder({
    guid: "unfiled_____",
    title: "unfiled",
    index: 2,
    id: 4,
    root: "unfiledBookmarksFolder",
    children: [
      makeBookmark({
        guid: "unfiledbm111",
        title: "Unfiled",
        uri: "https://example.com/unfiled",
        index: 0,
        id: 116,
      }),
    ],
  });
  const mobile = makeFolder({
    guid: "mobile______",
    title: "mobile",
    index: 3,
    id: 5,
    root: "mobileFolder",
    children: [
      makeBookmark({
        guid: "mobilebm1111",
        title: "Mobile",
        uri: "https://example.com/mobile",
        index: 0,
        id: 117,
      }),
    ],
  });
  const extra = makeFolder({
    guid: "tagsfolder12",
    title: "Tags",
    index: 4,
    id: 118,
    root: "tagsFolder",
    children: [
      makeBookmark({
        guid: "extrabm11111",
        title: "Extra",
        uri: "https://example.com/extra",
        index: 0,
        id: 119,
      }),
    ],
  });
  const root = makeFolder({
    guid: "root________",
    title: "",
    index: 0,
    id: 1,
    root: "placesRoot",
    children: [menu, toolbar, unfiled, mobile, extra],
  });
  const loaded = loadPlacesBackup(JSON.stringify(root));
  if (loaded.status !== "ok") {
    throw new Error(`delete fixture should be valid, got ${loaded.status}`);
  }
  return loaded.document;
}

function makePane(selection: NodeId[] = [], cursorId: NodeId | null = null): PaneState {
  return {
    expanded: new Set<NodeId>(),
    selection,
    cursorId,
    anchorId: cursorId,
    scrollTop: 0,
  };
}

describe("resolveDeleteTargets", () => {
  it("uses the selection payload instead of the cursor and prunes descendants", () => {
    const doc = loadDeleteDoc();
    expect(
      resolveDeleteTargets(doc, makePane(["bookmark1111"], "folderAaaaaa")),
    ).toEqual(["bookmark1111"]);
    expect(
      resolveDeleteTargets(
        doc,
        makePane(["bookmarkA111", "folderAaaaaa", "bookmark1111"], "toolbarbm111"),
      ),
    ).toEqual(["folderAaaaaa", "bookmark1111"]);
  });

  it("filters built-in and extra-root locks from mixed selections", () => {
    const doc = loadDeleteDoc();
    expect(
      resolveDeleteTargets(
        doc,
        makePane(
          ["menu________", "bookmark1111", "tagsfolder12", "extrabm11111"],
          "folderAaaaaa",
        ),
      ),
    ).toEqual(["bookmark1111"]);
    expect(
      resolveDeleteTargets(doc, makePane(["menu________", "bookmark1111"])),
    ).toEqual(["bookmark1111"]);
  });

  it("never falls back to the cursor for locked-only or stale-only selections", () => {
    const doc = loadDeleteDoc();
    expect(
      resolveDeleteTargets(doc, makePane(["menu________", "tagsfolder12"], "bookmark1111")),
    ).toEqual([]);
    expect(
      resolveDeleteTargets(doc, makePane(["missingnode1", "alsomissing1"], "bookmark1111")),
    ).toEqual([]);
    expect(
      resolveDeleteTargets(doc, makePane(["missingnode1", "bookmark1111"], "folderAaaaaa")),
    ).toEqual(["bookmark1111"]);
  });

  it("uses only an existing, deletable cursor when the raw selection is empty", () => {
    const doc = loadDeleteDoc();
    expect(resolveDeleteTargets(doc, makePane([], "folderAaaaaa"))).toEqual(["folderAaaaaa"]);
    expect(resolveDeleteTargets(doc, makePane([], null))).toEqual([]);
    expect(resolveDeleteTargets(doc, makePane([], "missingnode1"))).toEqual([]);
    expect(resolveDeleteTargets(doc, makePane([], "menu________"))).toEqual([]);
    expect(resolveDeleteTargets(doc, makePane([], "root________"))).toEqual([]);
    expect(resolveDeleteTargets(doc, makePane([], "extrabm11111"))).toEqual([]);
  });
});

describe("planDelete", () => {
  it("exports the confirmation threshold", () => {
    expect(DELETE_CONFIRM_THRESHOLD).toBe(10);
  });

  it("strictly rejects empty, missing, and locked input before payload filtering", () => {
    const doc = loadDeleteDoc();
    const rejected = [
      [],
      ["missingnode1"],
      ["menu________"],
      ["root________"],
      ["tagsfolder12"],
      ["extrabm11111"],
      ["menu________", "bookmark1111"],
      ["bookmark1111", "missingnode1"],
    ];
    for (const ids of rejected) {
      const result = planDelete(doc, ids);
      expect(result.ok, JSON.stringify(ids)).toBe(false);
      expect(result.ok ? null : result.error).toEqual(expect.any(String));
    }
    expect(doc.nodes["bookmark1111"]).toBeDefined();
    expect(doc.nodes["menu________"].children).toContain("bookmark1111");
  });

  it("prunes to tree-ordered top IDs and counts deduplicated subtree pre-order by kind", () => {
    const doc = loadDeleteDoc();
    const result = planDelete(doc, [
      "bookmark1111",
      "bookmarkA111",
      "folderBbbbbb",
      "folderAaaaaa",
      "folderAaaaaa",
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.topIds).toEqual(["folderAaaaaa", "folderBbbbbb", "bookmark1111"]);
    expect(result.removedIds).toEqual([
      "folderAaaaaa",
      "bookmarkA111",
      "separator111",
      "opaqueaaaaaa",
      "opaquechild1",
      "insideRef001",
      "folderBbbbbb",
      "bookmarkB222",
      "bookmark1111",
    ]);
    expect(result.removedCount).toBe(9);
    expect(result.removedIds).toHaveLength(result.removedCount);
    expect(result.counts).toEqual({ folders: 2, bookmarks: 5, separators: 1, opaque: 1 });
    expect(Object.values(result.counts).reduce((sum, count) => sum + count, 0)).toBe(
      result.removedCount,
    );
  });

  it("enforces D14 with the exact friendly label and blocks the whole multi-root plan", () => {
    const doc = loadDeleteDoc();
    const lastChild = planDelete(doc, ["unfiledbm111"]);
    expect(lastChild).toEqual({
      ok: false,
      error: 'Cannot empty the built-in root "Other Bookmarks".',
    });

    // Deleting bookmark1111 alone would be allowed; the unfiled deletion makes
    // the entire multi-built-in request fail without changing either root.
    const beforeMenu = [...doc.nodes["menu________"].children];
    const atomic = planDelete(doc, ["bookmark1111", "unfiledbm111"]);
    expect(atomic).toEqual({
      ok: false,
      error: 'Cannot empty the built-in root "Other Bookmarks".',
    });
    expect(doc.nodes["menu________"].children).toEqual(beforeMenu);
    expect(doc.nodes["unfiled_____"].children).toEqual(["unfiledbm111"]);
  });

  it("uses the built-in fallback label when getDisplayName returns empty", () => {
    const doc = loadDeleteDoc();
    const rootNode = doc.nodes["unfiled_____"];
    const raw: Record<string, unknown> = { ...rootNode.raw, title: "" };
    delete raw.root;
    const modified: DocumentState = {
      ...doc,
      nodes: {
        ...doc.nodes,
        "unfiled_____": { ...rootNode, raw },
      },
    };
    expect(planDelete(modified, ["unfiledbm111"])).toEqual({
      ok: false,
      error: 'Cannot empty the built-in root "Other Bookmarks".',
    });
  });

  it("counts unique surviving bookmark referrers in document pre-order", () => {
    const doc = loadDeleteDoc();
    const result = planDelete(doc, ["folderBbbbbb", "folderAaaaaa"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // referrer0001 has two matching parameters but is one referrer. The
    // referrer inside folderA is removed, and unknown-field/non-matches do not count.
    expect(result.placeReferenceIds).toEqual(["referrer0001", "referrer0002"]);
    expect(result.placeReferenceCount).toBe(2);
  });

  it("does not scan non-bookmarks, non-string URIs, or unknown-field references", () => {
    const doc = loadDeleteDoc();
    const separator = doc.nodes["separator222"];
    const nonString = doc.nodes["nonmatch0001"];
    const modified: DocumentState = {
      ...doc,
      nodes: {
        ...doc.nodes,
        "separator222": {
          ...separator,
          raw: { ...separator.raw, uri: "place:parent=folderAaaaaa" },
        },
        "nonmatch0001": { ...nonString, raw: { ...nonString.raw, uri: 42 } },
      },
    };
    const result = planDelete(modified, ["folderAaaaaa"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.placeReferenceIds).toEqual(["referrer0001"]);
    expect(result.placeReferenceCount).toBe(1);
  });
});
