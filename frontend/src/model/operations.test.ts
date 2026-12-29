import { describe, expect, it } from "vitest";
import type { DocumentState, OperationEnv } from "./types";
import { loadPlacesBackup, prepareSave } from "../schema/places/adapter";
import { createOperationEnv } from "../schema/places/identity";
import { rewritePlaceUri } from "../schema/places/references";
import {
  createValidPlacesDoc,
  findChild,
  makeBookmark,
  makeFolder,
  makeSeparator,
} from "../schema/places/fixtures/builders";
import {
  applyDrop,
  copyNodes,
  deleteNodes,
  editNode,
  insertCopiedTrees,
  moveNodes,
  snapshotSubtrees,
} from "./operations";
import { resolveDrop } from "./dnd";

function makeOpsDoc(): DocumentState {
  const bA = makeBookmark({
    guid: "bookmarkA111",
    title: "Firefox Help",
    uri: "place:parent=folderAaaaaa&parent=menu________&sort=8",
    index: 0,
    id: 11,
    tags: "alpha,beta",
    unknownField: { keep: [1, 2, 3] },
  });
  const folderA = makeFolder({
    guid: "folderAaaaaa",
    title: "Folder A",
    index: 0,
    id: 10,
    children: [
      bA,
      makeBookmark({
        guid: "bookmarkB222",
        title: "Folder child",
        uri: "https://example.com/child",
        index: 1,
        id: 21,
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
      makeSeparator({ guid: "separator111", index: 1, id: 13 }),
      makeBookmark({ guid: "bookmark1111", title: "Bookmark 1", uri: "https://example.com/1", index: 2, id: 14 }),
      makeBookmark({ guid: "bookmark2222", title: "Bookmark 2", uri: "https://example.com/2", index: 3, id: 15 }),
      makeBookmark({ guid: "bookmark3333", title: "Bookmark 3", uri: "https://example.com/3", index: 4, id: 16 }),
    ],
  });
  const toolbar = makeFolder({
    guid: "toolbar_____",
    title: "toolbar",
    index: 1,
    id: 3,
    root: "toolbarFolder",
    children: [
      makeBookmark({ guid: "toolbarbm111", title: "Toolbar", uri: "https://example.com/tb", index: 0, id: 17 }),
      makeFolder({
        guid: "toolbarfld12",
        title: "Toolbar Folder",
        index: 1,
        id: 22,
        children: [
          makeBookmark({ guid: "toolbarchild", title: "Nested", uri: "https://example.com/n", index: 0, id: 23 }),
        ],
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
      makeBookmark({ guid: "unfiledbm111", title: "Unfiled", uri: "https://example.com/u", index: 0, id: 18 }),
    ],
  });
  const mobile = makeFolder({
    guid: "mobile______",
    title: "mobile",
    index: 3,
    id: 5,
    root: "mobileFolder",
    children: [
      makeBookmark({ guid: "mobilebm1111", title: "Mobile", uri: "https://example.com/m", index: 0, id: 19 }),
    ],
  });
  const doc = makeFolder({
    guid: "root________",
    title: "",
    index: 0,
    id: 1,
    root: "placesRoot",
    children: [menu, toolbar, unfiled, mobile],
  });
  const loaded = loadPlacesBackup(JSON.stringify(doc));
  if (loaded.status !== "ok") throw new Error("ops fixture should be valid");
  return loaded.document;
}

function makeEnv(state: DocumentState, now = 5000): OperationEnv {
  let guidCounter = 0;
  return createOperationEnv({
    now: () => now,
    nextId: state.nextId,
    guidGenerator: () => `n${String((guidCounter += 1)).padStart(11, "0")}`,
  });
}

describe("moveNodes", () => {
  it("reorders within a parent, touching moved node and parent only", () => {
    const state = makeOpsDoc();
    const result = moveNodes(state, ["bookmark3333"], "menu________", 2, makeEnv(state, 7000));
    expect(result.ok).toBe(true);
    expect(result.changed).toBe(true);
    if (!result.ok) return;
    const menu = result.state.nodes["menu________"];
    expect(menu.children.slice(0, 4)).toEqual([
      "folderAaaaaa",
      "separator111",
      "bookmark3333",
      "bookmark1111",
    ]);
    expect(result.state.nodes["bookmark3333"].raw.lastModified).toBe(7000);
    expect(result.state.nodes["menu________"].raw.lastModified).toBe(7000);
    expect(result.state.nodes["bookmark1111"].raw.lastModified).toBe(1000);
    expect(result.state.nodes["bookmark3333"].parentId).toBe("menu________");
    expect(result.state.dirty).toBe(true);
    // Source state untouched.
    expect(state.nodes["menu________"].children[2]).toBe("bookmark1111");
  });

  it("moves across folders and preserves descendants, identity and unknown fields", () => {
    const state = makeOpsDoc();
    const before = state.nodes["toolbarfld12"];
    const result = moveNodes(state, ["toolbarfld12"], "unfiled_____", 1, makeEnv(state, 8000));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const moved = result.state.nodes["toolbarfld12"];
    expect(moved.parentId).toBe("unfiled_____");
    expect(moved.children).toEqual(["toolbarchild"]);
    expect(result.state.nodes["toolbarchild"].parentId).toBe("toolbarfld12");
    expect(moved.raw).toEqual({ ...before.raw, lastModified: 8000 });
    expect(moved.raw.lastModified).toBe(8000);
    expect(result.state.nodes["unfiled_____"].children).toEqual([
      "unfiledbm111",
      "toolbarfld12",
    ]);
    expect(result.state.nodes["toolbar_____"].children).toEqual(["toolbarbm111"]);
    expect(result.state.nodes["toolbar_____"].raw.lastModified).toBe(8000);
    expect(result.state.nodes["unfiled_____"].raw.lastModified).toBe(8000);
  });

  it("preserves relative order of multi-node moves in tree pre-order", () => {
    const state = makeOpsDoc();
    const result = moveNodes(
      state,
      ["bookmark3333", "bookmark1111"],
      "menu________",
      2,
      makeEnv(state),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Normalized to tree pre-order: bookmark1111 then bookmark3333.
    expect(result.state.nodes["menu________"].children.slice(0, 5)).toEqual([
      "folderAaaaaa",
      "separator111",
      "bookmark1111",
      "bookmark3333",
      "bookmark2222",
    ]);
  });

  it("treats in-place drops as no-ops with no timestamps or changes", () => {
    const state = makeOpsDoc();
    const result = moveNodes(state, ["bookmark3333"], "menu________", 4, makeEnv(state, 9000));
    expect(result.ok).toBe(true);
    expect(result.changed).toBe(false);
    expect(result.noOp).toBe(true);
    expect(result.state).toBe(state);
    expect(state.nodes["menu________"].raw.lastModified).toBe(1000);
  });

  it("clamps moved timestamps to >= dateAdded", () => {
    const state = makeOpsDoc();
    const result = moveNodes(state, ["bookmark3333"], "unfiled_____", 1, makeEnv(state, 500));
    // bookmark3333 dateAdded is 1000, now is 500 -> stays >= 1000
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.nodes["bookmark3333"].raw.lastModified).toBe(1000);
  });

  it("rejects built-ins, cycles, non-folder destinations, root destination and D14", () => {
    const state = makeOpsDoc();
    const env = makeEnv(state);
    expect(moveNodes(state, ["menu________"], "toolbar_____", 0, env).ok).toBe(false);
    expect(moveNodes(state, ["folderAaaaaa"], "folderAaaaaa", 0, env).ok).toBe(false);
    expect(moveNodes(state, ["folderAaaaaa"], "bookmarkA111", 0, env).ok).toBe(false);
    expect(moveNodes(state, ["bookmark1111"], "root________", 0, env).ok).toBe(false);
    expect(moveNodes(state, ["bookmark1111"], "bookmark2222", 0, env).ok).toBe(false);
    const d14 = moveNodes(state, ["unfiledbm111"], "toolbar_____", 0, env);
    expect(d14.ok).toBe(false);
    expect(d14.error).toMatch(/Other Bookmarks/);
    // All failed operations leave state untouched.
    expect(state.nodes["unfiled_____"].children).toEqual(["unfiledbm111"]);
  });
});

describe("copyNodes and copy references", () => {
  it("copies a folder subtree with fresh identities/timestamps and rewrites place:parent refs", () => {
    const state = makeOpsDoc();
    const result = copyNodes(state, ["folderAaaaaa"], "unfiled_____", 1, makeEnv(state, 6000));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const insertedFolderId = result.insertedIds![0];
    expect(insertedFolderId).not.toBe("folderAaaaaa");
    expect(insertedFolderId).toMatch(/^[A-Za-z0-9_-]{12}$/);

    const newFolder = result.state.nodes[insertedFolderId];
    expect(newFolder.raw.title).toBe("Folder A"); // no "(copy)" suffix (D8)
    expect(newFolder.raw.id).not.toBe(10);
    expect(newFolder.parentId).toBe("unfiled_____");
    expect(newFolder.children).toHaveLength(2);

    const newBookmarkId = newFolder.children[0];
    const newBookmark = result.state.nodes[newBookmarkId];
    expect(newBookmarkId).not.toBe("bookmarkA111");
    expect(newBookmark.raw.dateAdded).toBe(6000);
    expect(newBookmark.raw.lastModified).toBe(6000);
    expect(newBookmark.raw.guid).toBe(newBookmarkId);
    expect(newBookmark.raw.id).not.toBe(11);
    expect(String(newBookmark.raw.tags)).toBe("alpha,beta");
    // Unknown fields deep-cloned.
    expect(newBookmark.raw.unknownField).toEqual({ keep: [1, 2, 3] });
    expect(newBookmark.raw.unknownField).not.toBe(state.nodes["bookmarkA111"].raw.unknownField);
    // place:parent referencing the copied folder is rewritten; external parent stays.
    expect(newBookmark.raw.uri).toBe(
      `place:parent=${insertedFolderId}&parent=menu________&sort=8`,
    );
    expect(state.nodes["bookmarkA111"].raw.uri).toBe(
      "place:parent=folderAaaaaa&parent=menu________&sort=8",
    );

    // Destination parent timestamp bumped; source untouched; nextId advanced.
    expect(result.state.nodes["unfiled_____"].raw.lastModified).toBe(6000);
    expect(result.state.nodes["menu________"].raw.lastModified).toBe(1000);
    expect(result.state.nextId).toBe(state.nextId + 3);
    expect(result.state.nodes["unfiled_____"].children).toEqual([
      "unfiledbm111",
      insertedFolderId,
    ]);
  });

  it("copies the last child out of a built-in root (unlike move)", () => {
    const state = makeOpsDoc();
    const result = copyNodes(state, ["unfiledbm111"], "toolbar_____", 2, makeEnv(state));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.insertedIds).toHaveLength(1);
    expect(result.state.nodes["unfiled_____"].children).toEqual(["unfiledbm111"]);
    expect(result.state.nodes["toolbar_____"].children).toHaveLength(3);
  });

  it("drops root marker on copies and preserves original field order", () => {
    const state = makeOpsDoc();
    const entry = state.nodes["folderAaaaaa"];
    const rawWithRoot = { ...entry.raw, root: "tagsFolder" } as Record<string, unknown>;
    const result = insertCopiedTrees(
      state,
      [{ oldId: "folderAaaaaa", raw: rawWithRoot, children: [] }],
      "unfiled_____",
      1,
      makeEnv(state),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const copied = result.state.nodes[result.insertedIds![0]];
    expect(copied.raw.root).toBeUndefined();
  });

  it("rejects copying into own subtree and locked payloads", () => {
    const state = makeOpsDoc();
    const env = makeEnv(state);
    expect(copyNodes(state, ["folderAaaaaa"], "folderAaaaaa", 0, env).ok).toBe(false);
    expect(copyNodes(state, ["folderAaaaaa"], "bookmarkA111", 0, env).ok).toBe(false);
    expect(copyNodes(state, ["menu________"], "toolbar_____", 0, env).ok).toBe(false);
    expect(copyNodes(state, [], "toolbar_____", 0, env).ok).toBe(false);
    expect(copyNodes(state, ["bookmark1111"], "root________", 0, env).ok).toBe(false);
  });

  it("retries guid and id collisions deterministically", () => {
    const state = makeOpsDoc();
    const guids = ["folderAaaaaa", "bookmarkA111", "c00000000001", "c00000000002"];
    let guidIndex = 0;
    const ids = [10, 21, 100, 101];
    let idIndex = 0;
    const env: OperationEnv = {
      now: () => 6000,
      newGuid: () => guids[guidIndex++] ?? `c${String(guidIndex).padStart(11, "0")}`,
      allocId: () => {
        const value = ids[idIndex++] ?? 200 + idIndex;
        // Include collisions with existing ids and ids below high-water.
        if (value === 21) return 10;
        return value;
      },
    };
    const result = copyNodes(state, ["folderAaaaaa"], "unfiled_____", 1, env);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const newFolderId = result.insertedIds![0];
    expect(newFolderId).toBe("c00000000001");
    expect(result.state.nodes[newFolderId].raw.id).not.toBe(10);
    expect(result.state.nodes[newFolderId].raw.id).not.toBe(21); // 21 already exists in doc
    expect(result.state.nextId).toBeGreaterThan(state.nextId);
  });

  it("snapshotSubtrees is immutable against later document changes", () => {
    const state = makeOpsDoc();
    const snap = snapshotSubtrees(state, ["folderAaaaaa"]);
    const edited = editNode(
      state,
      "bookmarkA111",
      { title: "Changed later" },
      makeEnv(state, 9000),
    );
    expect(edited.ok).toBe(true);
    const result = insertCopiedTrees(
      edited.state,
      snap,
      "unfiled_____",
      1,
      makeEnv(edited.state, 9500),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const copiedFolder = result.state.nodes[result.insertedIds![0]];
    const copiedBookmark = result.state.nodes[copiedFolder.children[0]];
    expect(copiedBookmark.raw.title).toBe("Firefox Help"); // snapshot, not edited state
  });
});

describe("editNode", () => {
  it("edits title/uri/tags as one command with canonical tags and timestamps", () => {
    const state = makeOpsDoc();
    const result = editNode(
      state,
      "bookmark1111",
      {
        title: "  Untrimmed title  ",
        uri: "place:sort=8&maxResults=10",
        tags: ["  b ", "a", "a b"],
      },
      makeEnv(state, 6000),
    );
    expect(result.ok).toBe(true);
    expect(result.changed).toBe(true);
    if (!result.ok) return;
    const node = result.state.nodes["bookmark1111"];
    expect(node.raw.title).toBe("  Untrimmed title  ");
    expect(node.raw.uri).toBe("place:sort=8&maxResults=10");
    expect(node.raw.tags).toBe("a,a b,b");
    expect(node.raw.lastModified).toBe(6000);
    expect(result.state.nodes["menu________"].raw.lastModified).toBe(6000);
    expect(state.nodes["bookmark1111"].raw.title).toBe("Bookmark 1");
  });

  it("removes tags key when all tags are cleared and accepts empty titles", () => {
    const state = makeOpsDoc();
    const cleared = editNode(state, "bookmarkA111", { tags: [] }, makeEnv(state, 6000));
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) return;
    expect("tags" in cleared.state.nodes["bookmarkA111"].raw).toBe(false);
    const emptyTitle = editNode(cleared.state, "bookmarkA111", { title: "" }, makeEnv(state, 6000));
    expect(emptyTitle.ok).toBe(true);
    if (!emptyTitle.ok) return;
    expect(emptyTitle.state.nodes["bookmarkA111"].raw.title).toBe("");
  });

  it("rejects invalid edits without mutating state, timestamps or dirty flag", () => {
    const state = makeOpsDoc();
    const env = makeEnv(state, 6000);
    const invalidCases: Array<[string, Parameters<typeof editNode>[2]]> = [
      ["bookmark1111", { title: 42 as unknown as string }],
      ["bookmark1111", { uri: "" }],
      ["bookmark1111", { uri: "not a uri" }],
      ["bookmark1111", { uri: "https://example.com/has space" }],
      ["bookmark1111", { uri: "1http://example.com" }],
      ["bookmark1111", { tags: ["a", ""] }],
      ["bookmark1111", { tags: ["a", "a"] }],
      ["bookmark1111", { tags: ["a,b"] }],
      ["bookmark1111", { tags: ["x".repeat(101)] }],
      ["menu________", { title: "Built-in root edit" }],
      ["menu________", { uri: "https://example.com/" }],
      ["separator111", { title: "Separator edit" }],
      ["separator111", { uri: "https://example.com/" }],
      ["folderAaaaaa", { uri: "https://example.com/" }],
      ["folderAaaaaa", { tags: ["a"] }],
      ["missingnode1", { title: "x" }],
    ];
    for (const [id, patch] of invalidCases) {
      const result = editNode(state, id, patch, env);
      expect(result.ok, `${id} ${JSON.stringify(patch)}`).toBe(false);
      expect(result.changed).toBe(false);
      expect(result.state).toBe(state);
      expect(state.nodes[id]?.raw.lastModified ?? 1000).toBe(1000);
    }
  });

  it("allows unusual URI schemes with a warning and reports long-title warning", () => {
    const state = makeOpsDoc();
    const env = makeEnv(state, 6000);
    const ftp = editNode(state, "bookmark1111", { uri: "ftp://example.com/file" }, env);
    expect(ftp.ok).toBe(true);
    expect(ftp.warnings?.some((w) => w.includes("ftp"))).toBe(true);

    const longTitle = editNode(state, "bookmark1111", { title: "x".repeat(5000) }, env);
    expect(longTitle.ok).toBe(true);
    expect(longTitle.warnings?.some((w) => w.includes("long"))).toBe(true);
  });

  it("no-op edits create no timestamps and no history-worthy changes", () => {
    const state = makeOpsDoc();
    const result = editNode(state, "bookmark1111", { title: "Bookmark 1" }, makeEnv(state, 9000));
    expect(result.ok).toBe(true);
    expect(result.changed).toBe(false);
    expect(result.noOp).toBe(true);
    expect(result.state).toBe(state);
    expect(state.nodes["bookmark1111"].raw.lastModified).toBe(1000);
    expect(state.nodes["menu________"].raw.lastModified).toBe(1000);
  });

  it("rejects opaque and legacy extra root-level node edits", () => {
    const state = makeOpsDoc();
    const opaqueState: DocumentState = {
      ...state,
      nodes: {
        ...state.nodes,
        opaqueaaaaaa: {
          id: "opaqueaaaaaa",
          kind: "opaque",
          parentId: "menu________",
          children: [],
          raw: { guid: "opaqueaaaaaa", title: "Opaque", type: "unknown", typeCode: 9, index: 9, dateAdded: 1000, lastModified: 1000, id: 99 },
        },
      },
    };
    expect(editNode(opaqueState, "opaqueaaaaaa", { title: "x" }, makeEnv(state)).ok).toBe(false);

    const legacyState: DocumentState = {
      ...state,
      nodes: {
        ...state.nodes,
        tagsfolder12: {
          id: "tagsfolder12",
          kind: "folder",
          parentId: "root________",
          children: [],
          raw: { guid: "tagsfolder12", title: "Tags", root: "tagsFolder", ...state.nodes["menu________"].raw },
        },
      },
    };
    legacyState.nodes["root________"] = {
      ...legacyState.nodes["root________"],
      children: [...legacyState.nodes["root________"].children, "tagsfolder12"],
    };
    expect(editNode(legacyState, "tagsfolder12", { title: "x" }, makeEnv(state)).ok).toBe(false);
  });
});

describe("applyDrop", () => {
  it("applies resolved moves/copies and rejects invalid/no-op drops", () => {
    const state = makeOpsDoc();
    const env = makeEnv(state, 6000);

    const moved = applyDrop(
      state,
      "move",
      ["bookmark3333"],
      { zone: "before", targetId: "bookmark1111" },
      env,
    );
    expect(moved.ok).toBe(true);
    expect(moved.changed).toBe(true);
    if (moved.ok) {
      expect(moved.state.nodes["menu________"].children.slice(2, 4)).toEqual([
        "bookmark3333",
        "bookmark1111",
      ]);
    }

    const copied = applyDrop(
      state,
      "copy",
      ["bookmark1111"],
      { zone: "into", targetId: "folderAaaaaa" },
      env,
    );
    expect(copied.ok).toBe(true);
    expect(copied.insertedIds).toHaveLength(1);

    const noOp = applyDrop(
      state,
      "move",
      ["bookmark3333"],
      { zone: "after", targetId: "bookmark2222" },
      env,
    );
    expect(noOp.ok).toBe(true);
    expect(noOp.changed).toBe(false);
    expect(noOp.state).toBe(state);

    const rejected = applyDrop(
      state,
      "move",
      ["unfiledbm111"],
      { zone: "into", targetId: "toolbar_____" },
      env,
    );
    expect(rejected.ok).toBe(false);
    expect(rejected.state).toBe(state);
  });
});

describe("rewritePlaceUri", () => {
  it("rewrites only parent parameters present in the copied guid map", () => {
    const map = new Map([
      ["aaaaaaaaaaaa", "bbbbbbbbbbbb"],
      ["cccccccccccc", "dddddddddddd"],
    ]);
    expect(rewritePlaceUri("place:parent=aaaaaaaaaaaa&parent=menu________&queryType=1", map)).toBe(
      "place:parent=bbbbbbbbbbbb&parent=menu________&queryType=1",
    );
    expect(rewritePlaceUri("place:parent=cccccccccccc&parent=aaaaaaaaaaaa", map)).toBe(
      "place:parent=dddddddddddd&parent=bbbbbbbbbbbb",
    );
    expect(rewritePlaceUri("place:sort=8&maxResults=10", map)).toBe("place:sort=8&maxResults=10");
    expect(rewritePlaceUri("https://example.com/?parent=aaaaaaaaaaaa", map)).toBe(
      "https://example.com/?parent=aaaaaaaaaaaa",
    );
    expect(rewritePlaceUri("place:?parent=aaaaaaaaaaaa", map)).toBe("place:?parent=bbbbbbbbbbbb");
  });

describe("depth and numeric-id guards", () => {
  function deepState() {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const chain: Record<string, unknown>[] = [];
    for (let i = 1; i <= 62; i += 1) {
      chain.push(
        makeFolder({
          guid: `f${String(i).padStart(11, "0")}`,
          title: `Chain ${i}`,
          index: i === 1 ? 0 : 0,
          id: 2000 + i,
          children:
            i === 62
              ? [
                  makeBookmark({
                    guid: "leaf00000001",
                    title: "Leaf",
                    uri: "https://example.com/leaf",
                    index: 0,
                    id: 3001,
                  }),
                ]
              : [],
        }),
      );
    }
    for (let i = 0; i < 61; i += 1) {
      chain[i].children = [chain[i + 1]];
    }
    const extraFolder = makeFolder({
      guid: "extraFolder1",
      title: "Extra Folder",
      index: 1,
      id: 3100,
      children: [
        makeBookmark({
          guid: "extraLeaf111",
          title: "Extra Leaf",
          uri: "https://example.com/el",
          index: 0,
          id: 3101,
        }),
      ],
    });
    const extraBookmark = makeBookmark({
      guid: "extraBkmk111",
      title: "Extra Bookmark",
      uri: "https://example.com/eb",
      index: 2,
      id: 3102,
    });
    menu.children = [chain[0], extraFolder, extraBookmark];
    const loaded = loadPlacesBackup(JSON.stringify(doc));
    if (loaded.status !== "ok") {
      throw new Error(`deep fixture invalid: ${loaded.status}`);
    }
    return loaded.document;
  }

  it("allows depth 64 and rejects moves/copies/drops that would exceed 64", () => {
    const state = deepState();
    const env = makeEnv(state);
    const deepest = "f00000000062";
    const leafMove = moveNodes(state, ["extraBkmk111"], deepest, 1, env);
    expect(leafMove.ok).toBe(true); // new depth exactly 64

    const moveTooDeep = moveNodes(state, ["extraFolder1"], deepest, 1, env);
    expect(moveTooDeep.ok).toBe(false);
    expect(moveTooDeep.error).toMatch(/maximum tree depth of 64/);
    expect(moveTooDeep.state).toBe(state);

    const copyTooDeep = copyNodes(state, ["extraFolder1"], deepest, 1, env);
    expect(copyTooDeep.ok).toBe(false);
    expect(copyTooDeep.error).toMatch(/maximum tree depth of 64/);
    expect(copyTooDeep.state).toBe(state);

    const dropTooDeep = applyDrop(
      state,
      "move",
      ["extraFolder1"],
      { zone: "into", targetId: deepest },
      env,
    );
    expect(dropTooDeep.ok).toBe(false);
    expect(dropTooDeep.error).toMatch(/maximum tree depth of 64/);
    expect(resolveDrop("copy", ["extraFolder1"], { zone: "into", targetId: deepest }, state).ok).toBe(
      false,
    );
  });

  it("fails a multi-node copy unchanged when numeric ids would exceed safe range", () => {
    const state = makeOpsDoc();
    const atLimit = { ...state, nextId: Number.MAX_SAFE_INTEGER };
    const folderCopy = copyNodes(
      atLimit,
      ["folderAaaaaa"], // 3 nodes -> needs 3 ids
      "unfiled_____",
      1,
      makeEnv(atLimit),
    );
    expect(folderCopy.ok).toBe(false);
    expect(folderCopy.error).toMatch(/fresh identities/i);
    expect(folderCopy.state).toBe(atLimit);

    const overLimit = { ...state, nextId: Number.MAX_SAFE_INTEGER + 1 };
    const failed = copyNodes(overLimit, ["bookmark1111"], "unfiled_____", 1, makeEnv(overLimit));
    expect(failed.ok).toBe(false);
    expect(failed.state).toBe(overLimit);
  });
  it("converts GUID generator exceptions and the final safe high-water boundary to atomic copy failures", () => {
    const state = makeOpsDoc();
    const throwingEnv: OperationEnv = {
      ...makeEnv(state),
      newGuid: () => {
        throw new Error("crypto unavailable");
      },
    };
    const thrown = copyNodes(state, ["bookmark1111"], "unfiled_____", 1, throwingEnv);
    expect(thrown.ok).toBe(false);
    expect(thrown.state).toBe(state);

    const atLimit = { ...state, nextId: Number.MAX_SAFE_INTEGER };
    const boundary = copyNodes(atLimit, ["bookmark1111"], "unfiled_____", 1, makeEnv(atLimit));
    expect(boundary.ok).toBe(false);
    expect(boundary.state).toBe(atLimit);
    expect(boundary.state.nextId).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe("deleteNodes", () => {
  it("removes a leaf, touches only its surviving parent, and preserves other raw nodes", () => {
    const state = makeOpsDoc();
    const originalMenuChildren = [...state.nodes["menu________"].children];
    const survivingBookmark = state.nodes["bookmarkA111"];
    const result = deleteNodes(state, ["bookmark2222"], makeEnv(state, 9000));
    expect(result.ok).toBe(true);
    expect(result.changed).toBe(true);
    if (!result.ok) return;
    expect(result.removedIds).toEqual(["bookmark2222"]);
    expect(result.state.nodes["bookmark2222"]).toBeUndefined();
    expect(result.state.nodes["menu________"].children).toEqual([
      "folderAaaaaa",
      "separator111",
      "bookmark1111",
      "bookmark3333",
    ]);
    expect(result.state.nodes["menu________"].raw.lastModified).toBe(9000);
    expect(result.state.nodes["bookmarkA111"]).toBe(survivingBookmark);
    expect(result.state.nodes["bookmarkA111"].raw.unknownField).toEqual({ keep: [1, 2, 3] });
    expect(result.state.nextId).toBe(state.nextId);
    expect(result.state.dirty).toBe(true);
    expect(state.nodes["menu________"].children).toEqual(originalMenuChildren);
    expect(state.nodes["menu________"].raw.lastModified).toBe(1000);
    expect(state.nodes["bookmark2222"].raw.lastModified).toBe(1000);
  });

  it("removes a complete subtree in pre-order without mutating deleted raw snapshots or nextId", () => {
    const state = makeOpsDoc();
    const removedIds = ["folderAaaaaa", "bookmarkA111", "bookmarkB222"];
    const originalRaw = new Map(removedIds.map((id) => [id, state.nodes[id].raw]));
    const originalMenuChildren = [...state.nodes["menu________"].children];
    const nextId = state.nextId;
    const result = deleteNodes(state, ["folderAaaaaa"], makeEnv(state, 8000));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.removedIds).toEqual(removedIds);
    for (const id of removedIds) {
      expect(result.state.nodes[id]).toBeUndefined();
      expect(state.nodes[id].raw).toBe(originalRaw.get(id));
      expect(state.nodes[id].raw.lastModified).toBe(1000);
    }
    expect(result.state.nodes["menu________"].children).toEqual([
      "separator111",
      "bookmark1111",
      "bookmark2222",
      "bookmark3333",
    ]);
    expect(result.state.nodes["menu________"].raw.lastModified).toBe(8000);
    expect(result.state.nodes["separator111"].raw).toBe(state.nodes["separator111"].raw);
    expect(result.state.nextId).toBe(nextId);
    expect(state.nodes["menu________"].children).toEqual(originalMenuChildren);
  });

  it("leaves an empty normal folder in memory and omits children/normalizes indexes on save", () => {
    const state = makeOpsDoc();
    const result = deleteNodes(
      state,
      ["bookmarkB222", "bookmarkA111"],
      makeEnv(state, 9000),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.removedIds).toEqual(["bookmarkA111", "bookmarkB222"]);
    expect(result.state.nodes["folderAaaaaa"].children).toEqual([]);
    expect(result.state.nodes["folderAaaaaa"].raw.lastModified).toBe(9000);
    expect(result.state.nodes["menu________"].raw.lastModified).toBe(1000);

    const prepared = prepareSave(result.state);
    expect(prepared.ok).toBe(true);
    expect(prepared.validation.errors).toEqual([]);
    const rootChildren = prepared.candidate.children as Record<string, unknown>[];
    const menu = rootChildren.find((child) => child.guid === "menu________")!;
    const menuChildren = menu.children as Record<string, unknown>[];
    const folder = menuChildren.find((child) => child.guid === "folderAaaaaa")!;
    expect(folder).not.toHaveProperty("children");
    expect(menuChildren.map((child) => child.index)).toEqual([0, 1, 2, 3, 4]);
  });

  it("allows a non-last built-in-root child deletion and prepares a valid normalized save", () => {
    const state = makeOpsDoc();
    const result = deleteNodes(state, ["bookmark1111"], makeEnv(state, 9000));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.nodes["menu________"].children).toEqual([
      "folderAaaaaa",
      "separator111",
      "bookmark2222",
      "bookmark3333",
    ]);
    const prepared = prepareSave(result.state);
    expect(prepared.ok).toBe(true);
    expect(prepared.validation.errors).toEqual([]);
    const rootChildren = prepared.candidate.children as Record<string, unknown>[];
    expect(rootChildren.map((child) => child.index)).toEqual([0, 1, 2, 3]);
    const menu = rootChildren.find((child) => child.guid === "menu________")!;
    const menuChildren = menu.children as Record<string, unknown>[];
    expect(menuChildren.map((child) => child.guid)).toEqual([
      "folderAaaaaa",
      "separator111",
      "bookmark2222",
      "bookmark3333",
    ]);
    expect(menuChildren.map((child) => child.index)).toEqual([0, 1, 2, 3]);
  });

  it("returns the original state for every rejected plan without reading the clock", () => {
    const state = makeOpsDoc();
    const before = JSON.stringify(state);
    let nowCalls = 0;
    const env: OperationEnv = {
      ...makeEnv(state),
      now: () => {
        nowCalls += 1;
        return 9000;
      },
    };
    const rejected = [
      [],
      ["missingnode1"],
      ["menu________"],
      ["menu________", "bookmark1111"],
      ["unfiledbm111"],
      ["bookmark1111", "unfiledbm111"],
    ];
    for (const ids of rejected) {
      const result = deleteNodes(state, ids, env);
      expect(result.ok, JSON.stringify(ids)).toBe(false);
      expect(result.changed).toBe(false);
      expect(result.state).toBe(state);
      expect(result.error).toEqual(expect.any(String));
    }
    expect(nowCalls).toBe(0);
    expect(JSON.stringify(state)).toBe(before);
    expect(state.nodes["menu________"].children).toContain("bookmark1111");
    expect(state.nodes["unfiled_____"].children).toEqual(["unfiledbm111"]);
  });

  it("leaves surviving place: references and unknown-field references byte-for-byte unchanged", () => {
    const state = makeOpsDoc();
    const referrer = state.nodes["bookmark1111"];
    const uri = "place:parent=folderAaaaaa&parent=bookmarkA111&queryType=1";
    const unknownField = { uri: "place:parent=folderAaaaaa", keep: ["&", "<"] };
    const modified: DocumentState = {
      ...state,
      nodes: {
        ...state.nodes,
        "bookmark1111": {
          ...referrer,
          raw: { ...referrer.raw, uri, unknownField },
        },
      },
    };
    const result = deleteNodes(modified, ["folderAaaaaa"], makeEnv(modified, 9000));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.nodes["bookmark1111"].raw.uri).toBe(uri);
    expect(result.state.nodes["bookmark1111"].raw.unknownField).toEqual(unknownField);
    expect(modified.nodes["bookmark1111"].raw.uri).toBe(uri);
  });
});
})
