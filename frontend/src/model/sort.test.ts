import { describe, expect, it } from "vitest";
import type { DocumentState, DocNode, PaneState } from "./types";
import { createOperationEnv } from "../schema/places/identity";
import { loadPlacesBackup } from "../schema/places/adapter";
import { commitHistory, createHistory, redoHistory, undoHistory } from "./history";
import { deleteNodes } from "./operations";
import { getCommandTargets, getVisibleRows } from "./selection";
import {
  createValidPlacesDoc,
  findChild,
  makeBookmark,
  makeFolder,
  makeOpaque,
  makeSeparator,
} from "../schema/places/fixtures/builders";
import {
  createTitleComparator,
  describeSortMessage,
  sortFolder,
  sortFolderChildren,
} from "./sort";

let guidCounter = 0;

function loadDocWithMenuChildren(children: Record<string, unknown>[]): DocumentState {
  const doc = createValidPlacesDoc();
  const menu = findChild(doc, "menu________")!;
  children.forEach((child, index) => {
    child.index = index;
  });
  menu.children = children;
  const result = loadPlacesBackup(JSON.stringify(doc));
  if (result.status !== "ok") throw new Error("fixture should be valid");
  return result.document;
}

function makeTestBookmark(title: string, index: number, extra: Record<string, unknown> = {}) {
  guidCounter += 1;
  return makeBookmark({
    guid: `t${String(guidCounter).padStart(11, "0")}`,
    title,
    uri: `https://example.com/${guidCounter}`,
    index,
    id: 500 + guidCounter,
    ...extra,
  });
}

function makeTestSeparator(index: number, extra: Record<string, unknown> = {}) {
  guidCounter += 1;
  return makeSeparator({
    guid: `s${String(guidCounter).padStart(11, "0")}`,
    title: "",
    index,
    id: 500 + guidCounter,
    ...extra,
  });
}

function envAt(now: number) {
  let guidCounterLocal = 0;
  return createOperationEnv({
    now: () => now,
    nextId: 1000,
    guidGenerator: () => `e${String((guidCounterLocal += 1)).padStart(11, "0")}`,
  });
}

function leftPaneFocus(pane: PaneState) {
  return { selection: [...pane.selection], cursorId: pane.cursorId };
}

function rightPaneFocus(pane: PaneState) {
  return { selection: [...pane.selection], cursorId: pane.cursorId };
}

describe("sortFolderChildren", () => {
  it("sorts the whole list when there are no separators", () => {
    const nodes: Record<string, DocNode> = {};
    const add = (id: string, title: string, kind: DocNode["kind"] = "bookmark") => {
      nodes[id] = {
        id,
        kind,
        parentId: "menu",
        children: [],
        raw: { title },
      };
    };
    add("f10", "File 10");
    add("a", "Alpha");
    add("f2", "File 2");
    const result = sortFolderChildren(["f10", "a", "f2"], nodes, createTitleComparator("en"));
    expect(result).toEqual(["a", "f2", "f10"]);
  });

  it("splits sections at separators, sorts each independently and keeps separator indices", () => {
    const nodes: Record<string, DocNode> = {};
    const add = (id: string, title: string, kind: DocNode["kind"] = "bookmark") => {
      nodes[id] = { id, kind, parentId: "menu", children: [], raw: { title } };
    };
    for (const [id, title] of [
      ["d", "D"],
      ["c", "C"],
      ["a", "A"],
      ["z", "Z"],
      ["b", "B"],
    ] as const) {
      add(id, title);
    }
    add("sep1", "", "separator");
    add("sep2", "", "separator");
    add("sep3", "", "separator");

    const input = ["d", "sep1", "c", "a", "sep2", "z", "b", "sep3"];
    const result = sortFolderChildren(input, nodes, createTitleComparator("en"));
    expect(result).toEqual(["d", "sep1", "a", "c", "sep2", "b", "z", "sep3"]);
    expect(result.indexOf("sep1")).toBe(input.indexOf("sep1"));
    expect(result.indexOf("sep2")).toBe(input.indexOf("sep2"));
    expect(result.indexOf("sep3")).toBe(input.indexOf("sep3"));
  });

  it("handles leading, trailing and consecutive separators as empty sections", () => {
    const nodes: Record<string, DocNode> = {};
    const add = (id: string, title: string, kind: DocNode["kind"] = "bookmark") => {
      nodes[id] = { id, kind, parentId: "menu", children: [], raw: { title } };
    };
    add("b", "B");
    add("a", "A");
    add("d", "D");
    add("c", "C");
    for (const id of ["s0", "s1", "s2", "s3"]) add(id, "", "separator");
    const input = ["s0", "b", "a", "s1", "s2", "d", "c", "s3"];
    expect(sortFolderChildren(input, nodes, createTitleComparator("en"))).toEqual([
      "s0",
      "a",
      "b",
      "s1",
      "s2",
      "c",
      "d",
      "s3",
    ]);
  });

  it("is stable for equal titles and treats missing/non-string titles as empty string", () => {
    const nodes: Record<string, DocNode> = {};
    const add = (id: string, raw: Record<string, unknown>) => {
      nodes[id] = { id, kind: "bookmark", parentId: "menu", children: [], raw };
    };
    add("first", { title: "same" });
    add("second", { title: "SAME" });
    add("missing", {});
    add("number", { title: 42 });
    add("third", { title: "same" });
    const result = sortFolderChildren(
      ["first", "missing", "second", "number", "third"],
      nodes,
      createTitleComparator("en"),
    );
    // Empty-string titles (missing, number) sort first and keep relative order;
    // equal titles keep original relative order.
    expect(result).toEqual(["missing", "number", "first", "second", "third"]);
  });

  it("keeps folders at the top of each section, sorted by title before non-folders", () => {
    const nodes: Record<string, DocNode> = {};
    const add = (id: string, title: string, kind: DocNode["kind"] = "bookmark") => {
      nodes[id] = { id, kind, parentId: "menu", children: [], raw: { title } };
    };
    add("bmZ", "Zebra");
    add("folderZ", "Zulu", "folder");
    add("folderA", "Alpha Folder", "folder");
    add("bmA", "Alpha");
    add("sep", "", "separator");
    add("folderB", "Beta Folder", "folder");
    add("bmB", "Beta");
    add("opaqueB", "Beta Opaque", "opaque");
    const result = sortFolderChildren(
      ["bmZ", "folderZ", "bmA", "folderA", "sep", "bmB", "folderB", "opaqueB"],
      nodes,
      createTitleComparator("en"),
    );
    expect(result).toEqual([
      "folderA",
      "folderZ",
      "bmA",
      "bmZ",
      "sep",
      "folderB",
      "bmB",
      "opaqueB",
    ]);
    // Separator index is unchanged and no folder/bookmark crosses it.
    expect(result.indexOf("sep")).toBe(4);
    // Second section keeps its folder first, then its non-folders by title.
    expect(result.slice(5)).toEqual(["folderB", "bmB", "opaqueB"]);
  });

  it("uses locale-aware case/accent-insensitive natural numeric collation", () => {
    const compare = createTitleComparator("en");
    expect(compare("File 2", "File 10")).toBeLessThan(0);
    expect(compare("alpha", "Alpha")).toBe(0);
    expect(compare("eclair", "éclair")).toBe(0);
  });
});

describe("sortFolder operation", () => {
  it("is a no-op for empty folders, only separators, section length <=1 or already sorted", () => {
    const doc = loadDocWithMenuChildren([
      makeTestBookmark("Already", 0),
      makeTestSeparator(1),
      makeTestBookmark("One", 2),
    ]);
    const result = sortFolder(doc, "menu________", envAt(9000), createTitleComparator("en"));
    expect(result.ok).toBe(true);
    expect(result.changed).toBe(false);
    expect(result.noOp).toBe(true);
    expect(result.state).toBe(doc);
    expect((result.state.nodes["menu________"].raw as Record<string, unknown>).lastModified).toBe(1000);

    const onlySep = loadDocWithMenuChildren([makeTestSeparator(0), makeTestSeparator(1)]);
    expect(sortFolder(onlySep, "menu________", envAt(9000)).changed).toBe(false);
  });

  it("updates order, folder and moved-child timestamps only, clamped >= dateAdded", () => {
    const b = makeTestBookmark("B", 0, { lastModified: 1000, dateAdded: 1000 });
    const a = makeTestBookmark("A", 1, { lastModified: 1000, dateAdded: 1000 });
    const c = makeTestBookmark("C", 2, { lastModified: 1000, dateAdded: 1000 });
    // C keeps index 2; A and B swap positions 0/1.
    const doc = loadDocWithMenuChildren([b, a, c]);
    const result = sortFolder(doc, "menu________", envAt(7000), createTitleComparator("en"));
    expect(result.ok).toBe(true);
    expect(result.changed).toBe(true);
    const menu = result.state.nodes["menu________"];
    const titles = menu.children.map((id) => result.state.nodes[id].raw.title);
    expect(titles).toEqual(["A", "B", "C"]);
    const movedIds = [menu.children[0], menu.children[1]];
    const unchangedId = menu.children[2];
    for (const id of movedIds) {
      expect(result.state.nodes[id].raw.lastModified).toBe(7000);
    }
    expect(result.state.nodes[unchangedId].raw.lastModified).toBe(1000);
    expect(menu.raw.lastModified).toBe(7000);

    const clampDoc = loadDocWithMenuChildren([
      makeTestBookmark("B", 0, { dateAdded: 9000, lastModified: 9000 }),
      makeTestBookmark("A", 1, { dateAdded: 9000, lastModified: 9000 }),
    ]);
    const clamped = sortFolder(clampDoc, "menu________", envAt(5000), createTitleComparator("en"));
    expect(clamped.state.nodes["menu________"].raw.lastModified).toBe(5000);
    for (const id of clamped.state.nodes["menu________"].children) {
      expect(clamped.state.nodes[id].raw.lastModified).toBe(9000);
    }
  });

  it("leaves separators and children that keep their index untouched", () => {
    const d = makeTestBookmark("D", 0, { lastModified: 1000 });
    const sep = makeTestSeparator(1, { lastModified: 1000 });
    const c = makeTestBookmark("C", 2, { lastModified: 1000 });
    const a = makeTestBookmark("A", 3, { lastModified: 1000 });
    const z = makeTestBookmark("Z", 4, { lastModified: 1000 });
    const doc = loadDocWithMenuChildren([d, sep, c, a, z]);
    const result = sortFolder(doc, "menu________", envAt(8000), createTitleComparator("en"));
    expect(result.state.nodes["menu________"].children.map((id) => result.state.nodes[id].raw.title)).toEqual([
      "D",
      "",
      "A",
      "C",
      "Z",
    ]);
    expect(result.state.nodes[sep.guid as string].raw.lastModified).toBe(1000);
    expect(result.state.nodes[d.guid as string].raw.lastModified).toBe(1000);
    expect(result.state.nodes[z.guid as string].raw.lastModified).toBe(1000);
    expect(result.state.nodes[a.guid as string].raw.lastModified).toBe(8000);
    expect(result.state.nodes[c.guid as string].raw.lastModified).toBe(8000);
  });

  it("rejects leaves, opaque nodes, extra root-level nodes and the document root", () => {
    const doc = loadDocWithMenuChildren([makeTestBookmark("A", 0)]);
    const leafId = doc.nodes["menu________"].children[0];
    expect(sortFolder(doc, leafId, envAt(9000)).error).toMatch(/Only folders/);
    expect(sortFolder(doc, "root________", envAt(9000)).ok).toBe(false);
  });

  it("keeps selections/cursors on guids in both panes and undo/redo restores order/timestamps", () => {
    const b = makeTestBookmark("B", 0, { lastModified: 1000 });
    const a = makeTestBookmark("A", 1, { lastModified: 1000 });
    const doc = loadDocWithMenuChildren([b, a]);
    const sorted = sortFolder(doc, "menu________", envAt(7000), createTitleComparator("en"));
    expect(sorted.ok).toBe(true);
    if (!sorted.ok) return;

    const leftPane: PaneState = {
      expanded: new Set(["menu________"]),
      selection: [b.guid as string],
      cursorId: b.guid as string,
      anchorId: b.guid as string,
      scrollTop: 0,
    };
    const rightPane: PaneState = {
      expanded: new Set(["menu________"]),
      selection: [a.guid as string],
      cursorId: a.guid as string,
      anchorId: a.guid as string,
      scrollTop: 0,
    };
    const leftTargets = getCommandTargets(sorted.state, leftPane);
    const rightTargets = getCommandTargets(sorted.state, rightPane);
    expect(leftTargets.selection).toEqual([b.guid as string]);
    expect(rightTargets.selection).toEqual([a.guid as string]);
    expect(
      getVisibleRows(sorted.state, leftPane.expanded).map((id) => sorted.state.nodes[id].raw.title),
    ).toEqual(["menu", "A", "B", "toolbar", "unfiled", "mobile"]);

    let history = createHistory(doc);
    history = commitHistory(history, sorted.state, {
      label: "Sort",
      viewBefore: { activePane: "left", panes: { left: leftPaneFocus(leftPane), right: rightPaneFocus(rightPane) } },
      viewAfter: { activePane: "left", panes: { left: leftPaneFocus(leftPane), right: rightPaneFocus(rightPane) } },
    });
    const undone = undoHistory(history);
    expect(undone.history.present.nodes).toEqual(doc.nodes);
    expect(undone.history.present.nodes["menu________"].raw.lastModified).toBe(1000);
    expect(undone.history.present.nodes[a.guid as string].raw.lastModified).toBe(1000);
    expect(undone.view?.panes.left?.selection).toEqual([b.guid as string]);
    const redone = redoHistory(undone.history);
    expect(redone.history.present.nodes).toEqual(sorted.state.nodes);
    expect(redone.history.present.nodes[a.guid as string].raw.lastModified).toBe(7000);
    expect(redone.history.present.nodes[b.guid as string].raw.lastModified).toBe(7000);
  });

  it("allows sorting the contents of a built-in root", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    menu.children = [
      makeTestBookmark("Z", 0),
      makeTestBookmark("A", 1),
    ];
    const result = loadPlacesBackup(JSON.stringify(doc));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const sorted = sortFolder(result.document, "menu________", envAt(7000), createTitleComparator("en"));
    expect(sorted.ok).toBe(true);
    expect(sorted.changed).toBe(true);
    expect(sorted.state.nodes["menu________"].children.map((id) => sorted.state.nodes[id].raw.title)).toEqual(
      ["A", "Z"],
    );
  });

  it("rejects opaque nodes with a clear error and supports friendly sort summary", () => {
    const base = createValidPlacesDoc();
    const menu = findChild(base, "menu________")!;
    menu.children = [makeOpaque({ guid: "opaqueaaaaaa", index: 0, id: 900 }), makeTestBookmark("A", 1)];
    (menu.children as unknown[]).forEach((c, i) => ((c as Record<string, unknown>).index = i));
    const loaded = loadPlacesBackup(JSON.stringify(base));
    expect(loaded.status).toBe("ok");
    if (loaded.status !== "ok") return;
    expect(sortFolder(loaded.document, "opaqueaaaaaa", envAt(9000)).ok).toBe(false);
    const sorted = sortFolder(loaded.document, "menu________", envAt(7000), createTitleComparator("en"));
    expect(sorted.ok).toBe(true);
    expect(describeSortMessage(sorted.state, "menu________")).toContain("Bookmarks Menu");
    expect(describeSortMessage(sorted.state, "menu________")).toMatch(/in \d+ section/);
  });
});

describe("context-menu sort availability", () => {
  it("requires a separator-delimited section with at least two members", async () => {
    const { canSortFolder, hasSortableSection } = await import("./sort");
    const twoSections = loadDocWithMenuChildren([
      makeTestBookmark("Solo", 0),
      makeTestSeparator(1),
      makeTestBookmark("Z", 2),
      makeTestBookmark("A", 3),
    ]);
    expect(canSortFolder(twoSections, "menu________")).toBe(true);
    expect(hasSortableSection(twoSections.nodes["menu________"].children, twoSections.nodes)).toBe(
      true,
    );

    const singletonSections = loadDocWithMenuChildren([
      makeTestBookmark("Solo", 0),
      makeTestSeparator(1),
      makeTestBookmark("One", 2),
    ]);
    expect(canSortFolder(singletonSections, "menu________")).toBe(false);

    const singleSection = loadDocWithMenuChildren([
      makeTestBookmark("B", 0),
      makeTestBookmark("A", 1),
    ]);
    expect(canSortFolder(singleSection, "menu________")).toBe(true);
    const leafId = singleSection.nodes["menu________"].children[0];
    expect(canSortFolder(singleSection, leafId)).toBe(false);
    expect(canSortFolder(singleSection, "root________")).toBe(false);
  });

  it("rejects extra root-level folders and allows built-in root contents", async () => {
    const { canSortFolder } = await import("./sort");
    const doc = createValidPlacesDoc();
    const root = doc as Record<string, unknown>;
    const extra = makeFolder({
      guid: "tagsfolder12",
      title: "Tags",
      index: 4,
      id: 90,
      root: "tagsFolder",
      children: [
        makeBookmark({ guid: "extrabm11111", title: "Z", index: 0, id: 91 }),
        makeBookmark({ guid: "extrabm22222", title: "A", index: 1, id: 92 }),
      ],
    });
    (root.children as unknown[]).push(extra);
    const loaded = loadPlacesBackup(JSON.stringify(doc));
    expect(loaded.status).toBe("ok");
    if (loaded.status !== "ok") return;
    expect(canSortFolder(loaded.document, "tagsfolder12")).toBe(false);
    expect(sortFolder(loaded.document, "tagsfolder12", envAt(9000)).ok).toBe(false);
    expect(canSortFolder(loaded.document, "menu________")).toBe(false); // fixture menu has 1 item
  });
});

describe("separator deletion followed by sorting", () => {
  it("merges the former sections while keeping the remaining separator fixed", () => {
    const b = makeTestBookmark("b", 0);
    const separator1 = makeTestSeparator(1);
    const a = makeTestBookmark("a", 2);
    const separator2 = makeTestSeparator(3);
    const c = makeTestBookmark("c", 4);
    const doc = loadDocWithMenuChildren([b, separator1, a, separator2, c]);
    const bId = b.guid as string;
    const separator1Id = separator1.guid as string;
    const aId = a.guid as string;
    const separator2Id = separator2.guid as string;
    const cId = c.guid as string;

    const deleted = deleteNodes(doc, [separator1Id], envAt(6000));
    expect(deleted.ok).toBe(true);
    if (!deleted.ok) return;
    expect(deleted.removedIds).toEqual([separator1Id]);
    expect(deleted.state.nodes["menu________"].children).toEqual([
      bId,
      aId,
      separator2Id,
      cId,
    ]);

    const sorted = sortFolder(
      deleted.state,
      "menu________",
      envAt(7000),
      createTitleComparator("en"),
    );
    expect(sorted.ok).toBe(true);
    if (!sorted.ok) return;
    expect(sorted.state.nodes["menu________"].children).toEqual([
      aId,
      bId,
      separator2Id,
      cId,
    ]);
    expect(sorted.state.nodes["menu________"].children.indexOf(separator2Id)).toBe(2);
    expect(sorted.state.nodes[separator2Id].raw.lastModified).toBe(1000);
    expect(sorted.state.nodes[cId].raw.lastModified).toBe(1000);
  });
});
