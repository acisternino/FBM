import { describe, expect, it } from "vitest";
import { createAppStore } from "./store";
import { getVisibleRows } from "./selection";
import { createFakeFileProvider, FAKE_SAMPLE_PATH } from "../platform/fake";
import {
  MINIMAL_PLACES_BACKUP,
  MINIMAL_PLACES_BACKUP_JSON,
} from "../schema/places/fixtures/minimal";
import { serializeDocument } from "../schema/places/adapter";
import {
  createRichPlacesDoc,
  findChild,
  cloneJson,
  createValidPlacesDoc,
} from "../schema/places/fixtures/builders";
import { copyNodes, editNode } from "./operations";
import { createOperationEnv } from "../schema/places/identity";
import { commitHistory } from "./history";

async function openStore(provider = createFakeFileProvider()) {
  const store = createAppStore(provider);
  await store.getState().openFile();
  return store;
}

function openedFile(content: string, path = "/virtual/custom.json") {
  return {
    path,
    content,
    fingerprint: { size: content.length, mtime: "2026-12-26T12:00:00Z", sha256: "0".repeat(64) },
  };
}

describe("application store", () => {
  it("loads a document with collapsed built-in rows in both panes", async () => {
    const provider = createFakeFileProvider();
    const store = await openStore(provider);
    const state = store.getState();
    expect(state.history).not.toBeNull();
    expect(state.repair).toBeNull();
    const doc = state.history!.present;
    expect(doc.filePath).toBe(FAKE_SAMPLE_PATH);
    expect(Object.keys(doc.nodes)).toHaveLength(9);
    expect(state.view.activePane).toBe("left");
    expect(state.inspectorOpen).toBe(true);
    expect(state.status?.text).toBe(`Opened ${FAKE_SAMPLE_PATH}`);
    expect(state.view.panes.left.expanded.size).toBe(0);
    expect(state.view.panes.right.expanded.size).toBe(0);
    expect(getVisibleRows(doc, state.view.panes.left.expanded)).toEqual([
      "menu________",
      "toolbar_____",
      "unfiled_____",
      "mobile______",
    ]);
  });

  it("keeps panes independent when expanding/collapsing and ignores chevron selection", async () => {
    const store = await openStore();
    const state = store.getState();
    state.toggleExpanded("left", "menu________");
    expect(getVisibleRows(store.getState().history!.present, store.getState().view.panes.left.expanded)).toEqual([
      "menu________",
      "KqtHyRpn9LM4",
      "sep_________",
      "toolbar_____",
      "unfiled_____",
      "mobile______",
    ]);
    expect(store.getState().view.panes.right.expanded.size).toBe(0);
    expect(store.getState().view.panes.left.selection).toEqual([]);
    expect(store.getState().view.panes.left.cursorId).toBeNull();
  });

  it("selects single/range/toggle rows with visible pre-order and anchor rules", async () => {
    let store = await openStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "KqtHyRpn9LM4");
    let pane = store.getState().view.panes.left;
    expect(pane.selection).toEqual(["KqtHyRpn9LM4"]);
    expect(pane.cursorId).toBe("KqtHyRpn9LM4");
    expect(pane.anchorId).toBe("KqtHyRpn9LM4");
    expect(store.getState().view.activePane).toBe("left");

    store.getState().selectRow("left", "toolbar_____", { range: true });
    pane = store.getState().view.panes.left;
    expect(pane.selection).toEqual(["KqtHyRpn9LM4", "sep_________", "toolbar_____"]);
    expect(pane.cursorId).toBe("toolbar_____");
    expect(pane.anchorId).toBe("KqtHyRpn9LM4");

    store.getState().selectRow("left", "KqtHyRpn9LM4");
    store.getState().selectRow("left", "unfiled_____", { toggle: true });
    pane = store.getState().view.panes.left;
    expect(pane.selection).toEqual(["KqtHyRpn9LM4", "unfiled_____"]);
    expect(pane.cursorId).toBe("unfiled_____");
    expect(pane.anchorId).toBe("KqtHyRpn9LM4");

    store.getState().selectRow("left", "KqtHyRpn9LM4", { toggle: true });
    pane = store.getState().view.panes.left;
    expect(pane.selection).toEqual(["unfiled_____"]);
    expect(pane.cursorId).toBe("KqtHyRpn9LM4");
    expect(pane.anchorId).toBe("KqtHyRpn9LM4");
  });

  it("reconciles selection/cursor/anchor on collapse", async () => {
    const store = await openStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().toggleExpanded("left", "KqtHyRpn9LM4");
    store.getState().selectRow("left", "h0AbCdEfGh12");
    expect(store.getState().view.panes.left.selection).toEqual(["h0AbCdEfGh12"]);

    store.getState().toggleExpanded("left", "KqtHyRpn9LM4");
    const pane = store.getState().view.panes.left;
    expect(pane.selection).toEqual([]);
    expect(pane.cursorId).toBe("KqtHyRpn9LM4");
    expect(pane.anchorId).toBe("KqtHyRpn9LM4");
  });

  it("handles keyboard cursor movement, preservation, extension and tree commands", async () => {
    const store = await openStore();
    const state = store.getState();
    state.toggleExpanded("left", "menu________");
    store.getState().moveCursor("left", "down");
    expect(store.getState().view.panes.left.cursorId).toBe("menu________");
    expect(store.getState().view.panes.left.selection).toEqual(["menu________"]);

    store.getState().moveCursor("left", "down");
    expect(store.getState().view.panes.left.cursorId).toBe("KqtHyRpn9LM4");
    expect(store.getState().view.panes.left.anchorId).toBe("KqtHyRpn9LM4");

    // Ctrl/Cmd+Arrow: cursor moves, selection/anchor stay.
    store.getState().moveCursor("left", "down", { preserveSelection: true });
    expect(store.getState().view.panes.left.cursorId).toBe("sep_________");
    expect(store.getState().view.panes.left.selection).toEqual(["KqtHyRpn9LM4"]);
    expect(store.getState().view.panes.left.anchorId).toBe("KqtHyRpn9LM4");

    // Shift+Arrow extends from anchor to new cursor.
    store.getState().moveCursor("left", "down", { extendSelection: true });
    expect(store.getState().view.panes.left.cursorId).toBe("toolbar_____");
    expect(store.getState().view.panes.left.selection).toEqual([
      "KqtHyRpn9LM4",
      "sep_________",
      "toolbar_____",
    ]);

    // Right on collapsed container expands without moving cursor.
    store.getState().selectRow("left", "menu________");
    store.getState().toggleExpanded("left", "menu________"); // collapse
    store.getState().selectRow("left", "menu________");
    store.getState().treeRight("left");
    expect(store.getState().view.panes.left.expanded.has("menu________")).toBe(true);
    expect(store.getState().view.panes.left.cursorId).toBe("menu________");
    store.getState().treeRight("left");
    expect(store.getState().view.panes.left.cursorId).toBe("KqtHyRpn9LM4");
    // Cursor-only movement preserves selection/anchor (plan §6).
    expect(store.getState().view.panes.left.selection).toEqual(["menu________"]);

    store.getState().treeRight("left"); // expand folder Kqt
    expect(store.getState().view.panes.left.expanded.has("KqtHyRpn9LM4")).toBe(true);
    store.getState().treeRight("left"); // move to child h0
    expect(store.getState().view.panes.left.cursorId).toBe("h0AbCdEfGh12");
    expect(store.getState().view.panes.left.selection).toEqual(["menu________"]);
    store.getState().treeLeft("left"); // parent Kqt
    expect(store.getState().view.panes.left.cursorId).toBe("KqtHyRpn9LM4");
    expect(store.getState().view.panes.left.selection).toEqual(["menu________"]);
    store.getState().treeEnter("left"); // collapse Kqt
    expect(store.getState().view.panes.left.expanded.has("KqtHyRpn9LM4")).toBe(false);
    store.getState().treeLeft("left"); // parent menu
    expect(store.getState().view.panes.left.cursorId).toBe("menu________");
    store.getState().treeEnter("left"); // collapse menu
    expect(store.getState().view.panes.left.expanded.has("menu________")).toBe(false);
  });

  it("supports Space toggle, select-all, Esc clear, Tab pane switch and scrollTop", async () => {
    const store = await openStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "KqtHyRpn9LM4");
    store.getState().moveCursor("left", "down", { preserveSelection: true });
    expect(store.getState().view.panes.left.cursorId).toBe("sep_________");
    store.getState().toggleCursorSelection("left");
    expect(store.getState().view.panes.left.selection).toEqual([
      "KqtHyRpn9LM4",
      "sep_________",
    ]);
    store.getState().selectAllVisible("left");
    expect(store.getState().view.panes.left.selection).toHaveLength(6);
    store.getState().clearSelection("left");
    expect(store.getState().view.panes.left.selection).toEqual([]);
    expect(store.getState().view.panes.left.cursorId).not.toBeNull();

    const focusBefore = store.getState().focusTreeRequest;
    store.getState().toggleActivePane();
    expect(store.getState().view.activePane).toBe("right");
    expect(store.getState().focusTreeRequest).toBe(focusBefore + 1);
    store.getState().toggleActivePane();
    expect(store.getState().view.activePane).toBe("left");

    store.getState().setPaneScrollTop("right", 123);
    expect(store.getState().view.panes.right.scrollTop).toBe(123);
    store.getState().setSplitRatio(0.9);
    expect(store.getState().splitRatio).toBe(0.85);
    store.getState().setSplitRatio(0.01);
    expect(store.getState().splitRatio).toBe(0.15);
  });

  it("reopens the inspector on single selection but not multi, and F2 focus requests", async () => {
    const store = await openStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().setInspectorOpen(false);
    store.getState().selectRow("left", "KqtHyRpn9LM4");
    expect(store.getState().inspectorOpen).toBe(true);

    store.getState().setInspectorOpen(false);
    store.getState().selectRow("left", "sep_________", { toggle: true });
    expect(store.getState().inspectorOpen).toBe(false); // multi-selection does not reopen

    store.getState().setInspectorOpen(false);
    store.getState().selectRow("left", "KqtHyRpn9LM4");
    const before = store.getState().focusTitleRequest;
    store.getState().focusTitleField();
    expect(store.getState().focusTitleRequest).toBe(before + 1);
    expect(store.getState().inspectorOpen).toBe(true);

    store.getState().selectRow("left", "sep_________", { toggle: true }); // multi
    store.getState().focusTitleField();
    expect(store.getState().focusTitleRequest).toBe(before + 1);
  });

  it("keeps the previous document unchanged when a new open fails pre-scan", async () => {
    const store = await openStore();
    const historyBefore = store.getState().history;
    const viewBefore = store.getState().view;
    store.getState().loadOpenedFile(openedFile('{"a":1,"a":2}'));
    expect(store.getState().history).toBe(historyBefore);
    expect(store.getState().view).toBe(viewBefore);
    expect(store.getState().status?.kind).toBe("error");
    expect(store.getState().status?.text).toContain("Duplicate object key");
  });

  it("opens invalid documents in repair mode with persistent status", async () => {
    const doc = cloneJson(MINIMAL_PLACES_BACKUP) as Record<string, unknown>;
    const menu = findChild(doc, "menu________")!;
    delete (menu.children as Record<string, unknown>[])[0].guid;
    const store = createAppStore(createFakeFileProvider());
    store.getState().loadOpenedFile(openedFile(JSON.stringify(doc), "/virtual/broken.json"));
    const state = store.getState();
    expect(state.history).toBeNull();
    expect(state.repair).not.toBeNull();
    expect(state.repair?.filePath).toBe("/virtual/broken.json");
    expect(state.persistentStatus).toMatch(/Repair mode — \d+ error/);
    expect(state.status?.text).toContain("repair mode");
  });

  it("Save As copy writes serialized 2-space text through the provider", async () => {
    const provider = createFakeFileProvider();
    const store = await openStore(provider);
    await store.getState().saveAsCopy();
    expect(provider.debug.saved).toHaveLength(1);
    const expected = serializeDocument(store.getState().history!.present);
    expect(provider.debug.saved[0].content).toBe(expected);
    expect(provider.debug.saved[0].content).toBe(
      JSON.stringify(MINIMAL_PLACES_BACKUP, null, 2) + "\n",
    );
    expect(store.getState().status?.text).toContain("Saved 2-space indented copy");

    const emptyStore = createAppStore(createFakeFileProvider());
    await emptyStore.getState().saveAsCopy();
    expect(emptyStore.getState().status?.kind).toBe("error");
  });

  it("loads rich documents with warnings and supports quit in fake mode", async () => {
    const provider = createFakeFileProvider({ sampleContent: JSON.stringify(createRichPlacesDoc()) });
    const store = await openStore(provider);
    const doc = store.getState().history!.present;
    expect(doc.validation.errors).toEqual([]);
    expect(doc.validation.warnings.length).toBeGreaterThan(0);
    store.getState().quitApp();
    expect(store.getState().status?.text).toBe("Quit requested");
    expect(MINIMAL_PLACES_BACKUP_JSON).toContain("root________");
  });
});

describe("remediation invariants", () => {
  it("ignores stale startup/manual open completions in reverse order", async () => {
    let resolveStartup!: (value: any) => void;
    let resolveManual!: (value: any) => void;
    const startupPromise = new Promise((resolve) => {
      resolveStartup = resolve;
    });
    const manualPromise = new Promise((resolve) => {
      resolveManual = resolve;
    });
    let manualCalled = false;
    const provider = {
      ...createFakeFileProvider(),
      openStartup: () => startupPromise as Promise<any>,
      openFile: () => {
        manualCalled = true;
        return manualPromise as Promise<any>;
      },
    };
    const store = createAppStore(provider);
    const startup = store.getState().openStartup();
    expect(manualCalled).toBe(false);
    const manual = store.getState().openFile();
    expect(manualCalled).toBe(true);

    const fileA = openedFile(
      JSON.stringify(createValidPlacesDoc()),
      "/virtual/manual.json",
    );
    const fileB = openedFile(
      JSON.stringify(createRichPlacesDoc()),
      "/virtual/startup.json",
    );
    resolveManual(fileA);
    await manual;
    expect(store.getState().history?.present.filePath).toBe("/virtual/manual.json");

    resolveStartup(fileB);
    await startup;
    // Stale startup completion must not replace the newer manual open.
    expect(store.getState().history?.present.filePath).toBe("/virtual/manual.json");
    expect(store.getState().status?.text).toContain("Opened /virtual/manual.json");
  });

  it("blocks Save As without calling the provider when the normalized candidate is invalid", async () => {
    const provider = createFakeFileProvider({
      sampleContent: JSON.stringify(createRichPlacesDoc()),
    });
    const store = await openStore(provider);
    const doc = store.getState().history!.present;
    const broken = {
      ...doc,
      nodes: {
        ...doc.nodes,
        aaaaaaaaaaaa: {
          ...doc.nodes["aaaaaaaaaaaa"],
          raw: { ...doc.nodes["aaaaaaaaaaaa"].raw, title: 42 },
        },
      },
    };
    store.setState({ history: { ...store.getState().history!, present: broken } });
    await store.getState().saveAsCopy();
    expect(provider.debug.saved).toHaveLength(0);
    expect(store.getState().status?.kind).toBe("error");
    expect(store.getState().status?.text).toMatch(/Save As blocked/);
  });

  it("reconciles pane expanded/selection when undo has no view metadata", async () => {
    const store = await openStore();
    const state = store.getState();
    const doc = state.history!.present;
    let guidSeq = 0;
    const env = createOperationEnv({
      now: () => 7000,
      nextId: doc.nextId,
      guidGenerator: () => `c${String((guidSeq += 1)).padStart(11, "0")}`,
    });
    const copied = copyNodes(doc, ["KqtHyRpn9LM4"], "unfiled_____", 1, env);
    expect(copied.ok).toBe(true);
    if (!copied.ok) return;
    const newId = copied.insertedIds![0];
    const history = commitHistory(state.history!, copied.state, { label: "Copy" });
    store.setState({
      history,
      view: {
        activePane: "left",
        panes: {
          left: {
            expanded: new Set([newId]),
            selection: [newId],
            cursorId: newId,
            anchorId: newId,
            scrollTop: 0,
          },
          right: {
            expanded: new Set(),
            selection: ["toolbar_____"],
            cursorId: "toolbar_____",
            anchorId: "toolbar_____",
            scrollTop: 0,
          },
        },
      },
    });
    store.getState().undo();
    const after = store.getState().view;
    expect(after.panes.left.expanded.has(newId)).toBe(false);
    expect(after.panes.left.selection).not.toContain(newId);
    expect(after.panes.left.cursorId).not.toBe(newId);
  });

  it("restores only the pane included in a partial ViewFocus", async () => {
    const store = await openStore(
      createFakeFileProvider({ sampleContent: JSON.stringify(createRichPlacesDoc()) }),
    );
    const state = store.getState();
    const doc = state.history!.present;
    const env = createOperationEnv({ now: () => 7000, nextId: doc.nextId });
    const edited = editNode(doc, "aaaaaaaaaaaa", { title: "X" }, env);
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    const history = commitHistory(state.history!, edited.state, {
      label: "Edit",
      viewBefore: {
        activePane: "left",
        panes: { left: { selection: ["aaaaaaaaaaaa"], cursorId: "aaaaaaaaaaaa" } },
      },
    });
    store.setState({
      history,
      view: {
        activePane: "right",
        panes: {
          left: { expanded: new Set(["menu________"]), selection: ["aaaaaaaaaaaa"], cursorId: "aaaaaaaaaaaa", anchorId: "aaaaaaaaaaaa", scrollTop: 0 },
          right: { expanded: new Set(["menu________"]), selection: ["toolbar_____"], cursorId: "toolbar_____", anchorId: "toolbar_____", scrollTop: 0 },
        },
      },
    });
    store.getState().undo();
    const view = store.getState().view;
    expect(view.panes.left.selection).toEqual(["aaaaaaaaaaaa"]);
    // Unaffected right pane keeps the user's current selection.
    expect(view.panes.right.selection).toEqual(["toolbar_____"]);
    expect(view.panes.right.cursorId).toBe("toolbar_____");
  });

  it("surfaces a committed-write warning from Save As", async () => {
    const provider = createFakeFileProvider();
    const original = provider.saveCopy;
    provider.saveCopy = async (content: string) => {
      const saved = await original(content);
      return saved ? { ...saved, warning: "directory fsync failed: injected" } : saved;
    };
    const store = await openStore(provider);
    await store.getState().saveAsCopy();
    expect(store.getState().status?.kind).toBe("warning");
    expect(store.getState().status?.text).toMatch(/finalization|warning/i);
  });
});

describe("Milestone 4 drag-and-drop store actions", () => {
  async function openRichStore() {
    const provider = createFakeFileProvider({
      sampleContent: JSON.stringify(createRichPlacesDoc()),
    });
    const store = createAppStore(provider);
    await store.getState().openFile();
    return store;
  }

  it("moves a row within a pane with history/selection and supports undo/redo", async () => {
    const store = await openRichStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "dddddddddddd");
    const before = store.getState().history!;
    const result = store.getState().dropNodes(
      "move",
      ["dddddddddddd"],
      "left",
      "left",
      { zone: "before", targetId: "aaaaaaaaaaaa" },
    );
    expect(result).toMatchObject({ ok: true, changed: true });
    const state = store.getState();
    expect(state.history!.past).toHaveLength(before.past.length + 1);
    expect(state.history!.past[state.history!.past.length - 1]?.label).toBe("Move");
    expect(state.history!.present.nodes["menu________"].children).toEqual([
      "dddddddddddd",
      "aaaaaaaaaaaa",
      "ssssssssssss",
      "bbbbbbbbbbbb",
      "ffffffffffff",
    ]);
    expect(state.history!.present.dirty).toBe(true);
    expect(state.view.panes.left.selection).toEqual(["dddddddddddd"]);
    expect(state.status?.text).toBe("Moved 1 item");
    expect(state.history!.present.nodes["dddddddddddd"].raw.lastModified).toBeGreaterThan(
      1000,
    );

    store.getState().undo();
    expect(store.getState().history!.present.nodes["menu________"].children).toEqual([
      "aaaaaaaaaaaa",
      "ssssssssssss",
      "bbbbbbbbbbbb",
      "ffffffffffff",
      "dddddddddddd",
    ]);
    expect(store.getState().view.panes.left.selection).toEqual(["dddddddddddd"]);
    expect(store.getState().status?.text).toBe("Undo: Move");

    store.getState().redo();
    expect(store.getState().history!.present.nodes["menu________"].children[0]).toBe(
      "dddddddddddd",
    );
    expect(store.getState().view.panes.left.selection).toEqual(["dddddddddddd"]);
  });

  it("copies into a destination folder on another pane and selects the copy there", async () => {
    const store = await openRichStore();
    const nodeCount = Object.keys(store.getState().history!.present.nodes).length;
    const result = store.getState().dropNodes(
      "copy",
      ["bbbbbbbbbbbb"],
      "left",
      "right",
      { zone: "into", targetId: "toolbar_____" },
    );
    expect(result).toMatchObject({ ok: true, changed: true });
    const state = store.getState();
    const doc = state.history!.present;
    expect(Object.keys(doc.nodes)).toHaveLength(nodeCount + 1);
    expect(doc.nodes["toolbar_____"].children).toHaveLength(2);
    const copiedId = state.view.panes.right.selection[0];
    expect(copiedId).toBeDefined();
    expect(copiedId).not.toBe("bbbbbbbbbbbb");
    expect(doc.nodes[copiedId].parentId).toBe("toolbar_____");
    expect(state.view.activePane).toBe("right");
    expect(state.view.panes.right.expanded.has("toolbar_____")).toBe(true);
    expect(state.view.panes.right.cursorId).toBe(copiedId);
    expect(state.history!.past[state.history!.past.length - 1]?.label).toBe("Copy");
    expect(state.status?.text).toBe("Copied 1 item");
    // Source remains intact.
    expect(doc.nodes["menu________"].children).toContain("bbbbbbbbbbbb");

    store.getState().undo();
    expect(store.getState().history!.present.nodes["toolbar_____"].children).toEqual([
      "eeeeeeeeeeee",
    ]);
    expect(store.getState().view.panes.right.selection).not.toContain(copiedId);
  });

  it("moves across panes, activates the destination and reconciles the source selection", async () => {
    const store = await openRichStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "bbbbbbbbbbbb");
    const result = store.getState().dropNodes(
      "move",
      ["bbbbbbbbbbbb"],
      "left",
      "right",
      { zone: "into", targetId: "mobile______" },
    );
    expect(result).toMatchObject({ ok: true, changed: true });
    const state = store.getState();
    expect(state.history!.present.nodes["menu________"].children).not.toContain(
      "bbbbbbbbbbbb",
    );
    expect(state.history!.present.nodes["mobile______"].children).toEqual([
      "222222222222",
      "bbbbbbbbbbbb",
    ]);
    expect(state.view.activePane).toBe("right");
    expect(state.view.panes.right.selection).toEqual(["bbbbbbbbbbbb"]);
    expect(state.view.panes.left.selection).toEqual([]);
    expect(state.status?.text).toBe("Moved 1 item");

    store.getState().undo();
    expect(store.getState().history!.present.nodes["menu________"].children).toContain(
      "bbbbbbbbbbbb",
    );
    expect(store.getState().history!.present.nodes["mobile______"].children).toEqual([
      "222222222222",
    ]);
    expect(store.getState().view.activePane).toBe("left");
    expect(store.getState().view.panes.left.selection).toEqual(["bbbbbbbbbbbb"]);
  });

  it("treats in-place drops as no-ops and rejects D14 moves while allowing the copy", async () => {
    const store = await openRichStore();
    const historyBefore = store.getState().history;
    const docBefore = historyBefore!.present;
    const noOp = store.getState().dropNodes(
      "move",
      ["ssssssssssss"],
      "left",
      "left",
      { zone: "after", targetId: "aaaaaaaaaaaa" },
    );
    expect(noOp).toMatchObject({ ok: true, changed: false, noOp: true });
    expect(store.getState().history).toBe(historyBefore);
    expect(store.getState().history!.present).toBe(docBefore);
    expect(store.getState().status?.text).toBe("No change");

    const blocked = store.getState().dropNodes(
      "move",
      ["111111111111"],
      "left",
      "right",
      { zone: "into", targetId: "toolbar_____" },
    );
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toMatch(/Other Bookmarks/);
    expect(store.getState().history).toBe(historyBefore);
    expect(store.getState().status?.kind).toBe("error");
    expect(store.getState().status?.text).toContain("Drop rejected");

    const copied = store.getState().dropNodes(
      "copy",
      ["111111111111"],
      "left",
      "right",
      { zone: "into", targetId: "toolbar_____" },
    );
    expect(copied).toMatchObject({ ok: true, changed: true });
    expect(store.getState().history!.present.nodes["unfiled_____"].children).toEqual([
      "111111111111",
    ]);
    expect(store.getState().history!.present.nodes["toolbar_____"].children).toHaveLength(
      2,
    );
  });

  it("prepares drag payloads from pruned selection and built-in exclusions", async () => {
    const store = await openRichStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().toggleExpanded("left", "ffffffffffff");
    store.getState().selectRow("left", "cccccccccccc");
    store.getState().selectRow("left", "ffffffffffff", { toggle: true });
    const selection = store.getState().view.panes.left.selection;
    expect(selection).toEqual(["ffffffffffff", "cccccccccccc"]);
    const pruned = store
      .getState()
      .prepareDragSelection("left", "ffffffffffff", true, selection);
    expect(pruned).toEqual(["ffffffffffff"]);
    expect(store.getState().view.panes.left.selection).toEqual([
      "ffffffffffff",
      "cccccccccccc",
    ]);

    store.getState().selectRow("left", "menu________");
    store.getState().selectRow("left", "aaaaaaaaaaaa", { toggle: true });
    const mixed = store.getState().view.panes.left.selection;
    expect(mixed).toEqual(["menu________", "aaaaaaaaaaaa"]);
    expect(
      store.getState().prepareDragSelection("left", "aaaaaaaaaaaa", true, mixed),
    ).toEqual(["aaaaaaaaaaaa"]);

    const single = store
      .getState()
      .prepareDragSelection("left", "bbbbbbbbbbbb", false, ["aaaaaaaaaaaa"]);
    expect(single).toEqual(["bbbbbbbbbbbb"]);
    expect(store.getState().view.panes.left.selection).toEqual(["bbbbbbbbbbbb"]);
    expect(store.getState().view.panes.left.cursorId).toBe("bbbbbbbbbbbb");
  });

  it("reorders with Alt+Arrow semantics and restores order through undo", async () => {
    const store = await openRichStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "dddddddddddd");
    expect(store.getState().reorderSelection(-1)).toBe(true);
    expect(store.getState().history!.present.nodes["menu________"].children).toEqual([
      "aaaaaaaaaaaa",
      "ssssssssssss",
      "bbbbbbbbbbbb",
      "dddddddddddd",
      "ffffffffffff",
    ]);
    expect(store.getState().status?.text).toBe("Moved 1 item up");
    expect(store.getState().history!.past[store.getState().history!.past.length - 1]?.label).toBe("Reorder up");
    store.getState().undo();
    expect(store.getState().history!.present.nodes["menu________"].children).toEqual([
      "aaaaaaaaaaaa",
      "ssssssssssss",
      "bbbbbbbbbbbb",
      "ffffffffffff",
      "dddddddddddd",
    ]);

    store.getState().selectRow("left", "aaaaaaaaaaaa");
    expect(store.getState().reorderSelection(-1)).toBe(false);
    expect(store.getState().status?.text).toBe("Already at the top of the folder.");
    expect(store.getState().history!.past).toHaveLength(0);

    store.getState().selectRow("left", "dddddddddddd");
    expect(store.getState().reorderSelection(1)).toBe(false);
    expect(store.getState().status?.text).toBe("Already at the bottom of the folder.");

    store.getState().toggleExpanded("left", "toolbar_____");
    store.getState().selectRow("left", "aaaaaaaaaaaa");
    store.getState().selectRow("left", "eeeeeeeeeeee", { toggle: true });
    expect(store.getState().reorderSelection(-1)).toBe(false);
    expect(store.getState().status?.kind).toBe("info");
    expect(store.getState().status?.text).toBe("Select rows in the same folder to reorder.");
  });
});
