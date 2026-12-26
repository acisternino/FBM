import { describe, expect, it } from "vitest";
import type { DocumentState } from "./types";
import { loadPlacesBackup } from "../schema/places/adapter";
import {
  makeBookmark,
  makeFolder,
  makeSeparator,
} from "../schema/places/fixtures/builders";
import { resolveDrop } from "./dnd";

function makeDndDoc(extraRoot?: Record<string, unknown>): DocumentState {
  const folderA = makeFolder({
    guid: "folderAaaaaa",
    title: "Folder A",
    index: 0,
    id: 10,
    children: [
      makeBookmark({ guid: "bookmarkA111", title: "A1", uri: "https://example.com/a1", index: 0, id: 11 }),
      makeBookmark({ guid: "bookmarkB222", title: "B1", uri: "https://example.com/b1", index: 1, id: 12 }),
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
      makeBookmark({ guid: "toolbarbm222", title: "Toolbar 2", uri: "https://example.com/tb2", index: 1, id: 20 }),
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
  const rootChildren = [menu, toolbar, unfiled, mobile];
  if (extraRoot) {
    extraRoot.index = rootChildren.length;
    rootChildren.push(extraRoot);
  }
  const doc = makeFolder({
    guid: "root________",
    title: "",
    index: 0,
    id: 1,
    root: "placesRoot",
    children: rootChildren,
  });
  const loaded = loadPlacesBackup(JSON.stringify(doc));
  if (loaded.status !== "ok") throw new Error("dnd fixture should be valid");
  return loaded.document;
}

function expectOk(result: ReturnType<typeof resolveDrop>) {
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("resolveDrop", () => {
  const doc = makeDndDoc();

  it("resolves before/after/into with final-index math and no-op detection", () => {
    const before = expectOk(
      resolveDrop("move", ["bookmark3333"], { zone: "before", targetId: "bookmark1111" }, doc),
    );
    expect(before.parentId).toBe("menu________");
    expect(before.index).toBe(2);
    expect(before.orderedChildren).toEqual([
      "folderAaaaaa",
      "separator111",
      "bookmark3333",
      "bookmark1111",
      "bookmark2222",
    ]);
    expect(before.noOp).toBe(false);

    const after = expectOk(
      resolveDrop("move", ["bookmark3333"], { zone: "after", targetId: "bookmark1111" }, doc),
    );
    expect(after.index).toBe(3);
    expect(after.orderedChildren).toEqual([
      "folderAaaaaa",
      "separator111",
      "bookmark1111",
      "bookmark3333",
      "bookmark2222",
    ]);

    const noOp = expectOk(
      resolveDrop("move", ["bookmark3333"], { zone: "after", targetId: "bookmark2222" }, doc),
    );
    expect(noOp.noOp).toBe(true);
    expect(noOp.orderedChildren).toEqual(doc.nodes["menu________"].children);

    const into = expectOk(
      resolveDrop("move", ["bookmark1111"], { zone: "into", targetId: "folderAaaaaa" }, doc),
    );
    expect(into.parentId).toBe("folderAaaaaa");
    expect(into.index).toBe(2);
    expect(into.orderedChildren).toEqual(["bookmarkA111", "bookmarkB222", "bookmark1111"]);
  });

  it("preserves relative order for multi-item payloads and computes index on filtered children", () => {
    const result = expectOk(
      resolveDrop(
        "move",
        ["bookmark3333", "bookmark1111"],
        { zone: "after", targetId: "bookmark2222" },
        doc,
      ),
    );
    expect(result.parentId).toBe("menu________");
    expect(result.index).toBe(3);
    expect(result.orderedChildren).toEqual([
      "folderAaaaaa",
      "separator111",
      "bookmark2222",
      "bookmark1111",
      "bookmark3333",
    ]);
  });

  it("rejects invalid targets and locked payloads", () => {
    const reject = (r: ReturnType<typeof resolveDrop>, pattern: RegExp) => {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(pattern);
    };

    reject(resolveDrop("move", ["bookmark1111"], { zone: "before", targetId: "letter" }, doc), /not found/i);
    reject(
      resolveDrop("move", ["menu________"], { zone: "into", targetId: "folderAaaaaa" }, doc),
      /locked|built-in/i,
    );
    reject(
      resolveDrop("move", ["folderAaaaaa"], { zone: "into", targetId: "bookmarkA111" }, doc),
      /itself|descendant/i,
    );
    reject(
      resolveDrop("copy", ["folderAaaaaa"], { zone: "before", targetId: "bookmarkA111" }, doc),
      /itself|descendant/i,
    );
    reject(
      resolveDrop("move", ["bookmark1111"], { zone: "before", targetId: "menu________" }, doc),
      /built-in|locked|root/i,
    );
    reject(
      resolveDrop("move", ["bookmark1111"], { zone: "into", targetId: "bookmark2222" }, doc),
      /Only folders/i,
    );
    reject(
      resolveDrop("move", ["bookmark1111"], { zone: "into", targetId: "root________" }, doc),
      /document root/i,
    );
    reject(
      resolveDrop("move", ["bookmark1111"], { zone: "before", targetId: "root________" }, doc),
      /document root/i,
    );
  });

  it("enforces D14 for move but allows copy of the last child out of a built-in root", () => {
    const blocked = resolveDrop(
      "move",
      ["unfiledbm111"],
      { zone: "into", targetId: "toolbar_____" },
      doc,
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error).toMatch(/Other Bookmarks/);

    const copyOk = expectOk(
      resolveDrop("copy", ["unfiledbm111"], { zone: "into", targetId: "toolbar_____" }, doc),
    );
    expect(copyOk.parentId).toBe("toolbar_____");
    expect(copyOk.index).toBe(2);

    // Moving within the same built-in root does not empty it.
    const reorder = expectOk(
      resolveDrop("move", ["toolbarbm111"], { zone: "after", targetId: "toolbarbm222" }, doc),
    );
    expect(reorder.noOp).toBe(false);
    expect(reorder.orderedChildren).toEqual(["toolbarbm222", "toolbarbm111"]);
  });

  it("allows moves/copies into built-in roots and rejects read-only extra root-level nodes", () => {
    const intoBuiltin = expectOk(
      resolveDrop("move", ["bookmark1111"], { zone: "into", targetId: "mobile______" }, doc),
    );
    expect(intoBuiltin.parentId).toBe("mobile______");
    expect(intoBuiltin.orderedChildren).toEqual(["mobilebm1111", "bookmark1111"]);

    const withExtra = makeDndDoc(
      makeFolder({ guid: "tagsfolder12", title: "Tags", id: 50, root: "tagsFolder", children: [
        makeBookmark({ guid: "extrabm11111", title: "Extra", uri: "https://example.com/e", index: 0, id: 51 }),
      ] }),
    );
    expect(
      resolveDrop("move", ["bookmark1111"], { zone: "into", targetId: "tagsfolder12" }, withExtra).ok,
    ).toBe(false);
    expect(
      resolveDrop("move", ["bookmark1111"], { zone: "before", targetId: "extrabm11111" }, withExtra).ok,
    ).toBe(false);
  });

  it("rejects empty payloads and nonexistent nodes", () => {
    expect(resolveDrop("move", [], { zone: "into", targetId: "menu________" }, doc).ok).toBe(false);
    expect(
      resolveDrop("move", ["missingnode1"], { zone: "into", targetId: "menu________" }, doc).ok,
    ).toBe(false);
  });

  it("supports copy mode without removing source siblings from index math", () => {
    const result = expectOk(
      resolveDrop("copy", ["bookmark1111"], { zone: "after", targetId: "bookmark3333" }, doc),
    );
    expect(result.parentId).toBe("menu________");
    expect(result.index).toBe(5);
    expect(result.noOp).toBe(false);
  });
});
