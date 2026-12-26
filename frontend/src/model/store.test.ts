import { describe, expect, it } from "vitest";
import { createAppStore, isAppDirty } from "./store";
import { getVisibleRows } from "./selection";
import {
  createFakeFileProvider,
  FAKE_COPY_PATH,
  FAKE_SAMPLE_PATH,
} from "../platform/fake";
import {
  MINIMAL_PLACES_BACKUP,
  MINIMAL_PLACES_BACKUP_JSON,
} from "../schema/places/fixtures/minimal";
import {
  buildNormalizedCandidate,
  serializeCandidate,
  serializeDocument,
} from "../schema/places/adapter";
import {
  createRichPlacesDoc,
  findChild,
  cloneJson,
  createValidPlacesDoc,
} from "../schema/places/fixtures/builders";
import { copyNodes, editNode } from "./operations";
import { createOperationEnv } from "../schema/places/identity";
import { commitHistory } from "./history";
import { DEFAULT_PREFERENCES, serializePreferences, type Preferences } from "./preferences";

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

    expect(store.getState().inspectorWidth).toBe(300);
    store.getState().setInspectorWidth(400.4);
    expect(store.getState().inspectorWidth).toBe(400);
    store.getState().setInspectorWidth(999);
    expect(store.getState().inspectorWidth).toBe(520);
    store.getState().setInspectorWidth(10);
    expect(store.getState().inspectorWidth).toBe(260);
    store.getState().setInspectorWidth(Number.NaN);
    expect(store.getState().inspectorWidth).toBe(260);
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
    const original = provider.saveDocument;
    provider.saveDocument = async (request) => {
      const response = await original(request);
      return response?.saved
        ? {
            ...response,
            saved: { ...response.saved, warning: "directory fsync failed: injected" },
          }
        : response;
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

describe("Milestone 5 clipboard and undo/redo store actions", () => {
  async function openRichClipboardStore() {
    const provider = createFakeFileProvider({
      sampleContent: JSON.stringify(createRichPlacesDoc()),
    });
    const store = createAppStore(provider);
    await store.getState().openFile();
    return store;
  }

  it("copies snapshots and pastes fresh copies repeatedly without clearing clipboard", async () => {
    const store = await openRichClipboardStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "aaaaaaaaaaaa");
    expect(store.getState().copySelection()).toBe(true);
    const copiedClipboard = store.getState().clipboard;
    expect(copiedClipboard.mode).toBe("copy");
    if (copiedClipboard.mode !== "copy") return;
    expect(copiedClipboard.sourceIds).toEqual(["aaaaaaaaaaaa"]);
    expect(store.getState().status?.text).toBe("Copied 1 item");
    expect(store.getState().history!.revision).toBe(0);
    expect(store.getState().history!.savedRevision).toBe(0);
    expect(isAppDirty(store.getState())).toBe(false);

    // Target is cursor-based: select the Toolbar built-in folder row.
    store.getState().selectRow("left", "toolbar_____");
    expect(store.getState().pasteClipboard()).toBe(true);
    let state = store.getState();
    let doc = state.history!.present;
    const firstId = state.view.panes.left.selection[0];
    expect(firstId).toBeDefined();
    expect(firstId).not.toBe("aaaaaaaaaaaa");
    expect(doc.nodes["toolbar_____"].children).toEqual(["eeeeeeeeeeee", firstId]);
    expect(doc.nodes[firstId].raw.title).toBe("Zebra");
    expect(state.view.panes.left.expanded.has("toolbar_____")).toBe(true);
    expect(state.view.panes.left.cursorId).toBe(firstId);
    expect(state.status?.text).toBe("Pasted 1 item");
    expect(state.history!.past).toHaveLength(1);
    expect(state.history!.past[0].label).toBe("Paste");
    expect(state.clipboard).toBe(copiedClipboard); // copy clipboard persists
    expect(isAppDirty(state)).toBe(true);

    // Pasting again uses the new leaf cursor's parent (toolbar) and fresh ids.
    expect(store.getState().pasteClipboard()).toBe(true);
    state = store.getState();
    doc = state.history!.present;
    const secondId = state.view.panes.left.selection[0];
    expect(secondId).toBeDefined();
    expect(secondId).not.toBe(firstId);
    expect(doc.nodes["toolbar_____"].children).toEqual([
      "eeeeeeeeeeee",
      firstId,
      secondId,
    ]);
    expect(state.history!.past).toHaveLength(2);
    const highWater = doc.nextId;

    // Undo restores selection/cursor and clears dirty back to the saved revision.
    store.getState().undo();
    state = store.getState();
    expect(state.history!.present.nodes["toolbar_____"].children).toEqual([
      "eeeeeeeeeeee",
      firstId,
    ]);
    expect(state.view.panes.left.selection).toEqual([firstId]);
    expect(state.view.panes.left.cursorId).toBe(firstId);
    expect(state.status?.text).toBe("Undo: Paste");
    expect(state.history!.present.nextId).toBe(highWater);
    expect(state.clipboard).toBe(copiedClipboard);
    store.getState().undo();
    state = store.getState();
    expect(state.history!.present.nodes["toolbar_____"].children).toEqual([
      "eeeeeeeeeeee",
    ]);
    expect(state.view.panes.left.selection).toEqual(["toolbar_____"]);
    expect(state.view.panes.left.cursorId).toBe("toolbar_____");
    expect(isAppDirty(state)).toBe(false);
    expect(state.history!.present.nextId).toBe(highWater);

    // Undo never rewinds the high-water mark; the next paste cannot reuse ids.
    expect(store.getState().pasteClipboard()).toBe(true);
    state = store.getState();
    const thirdId = state.view.panes.left.selection[0];
    expect(thirdId).toBeDefined();
    expect(thirdId).not.toBe(firstId);
    expect(thirdId).not.toBe(secondId);
    expect(state.history!.present.nodes["toolbar_____"].children).toContain(thirdId);

    store.getState().redo();
    // A new action after undo truncated the redo branch; this redo is a no-op.
    expect(store.getState().history!.future).toHaveLength(0);
  });

  it("cuts live ids, pastes as a move via cursor target, clears clipboard and restores views", async () => {
    const store = await openRichClipboardStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "dddddddddddd");
    expect(store.getState().cutSelection()).toBe(true);
    let state = store.getState();
    expect(state.clipboard.mode).toBe("cut");
    if (state.clipboard.mode === "cut") {
      expect(state.clipboard.entries).toEqual([
        { id: "dddddddddddd", parentId: "menu________" },
      ]);
    }
    expect(state.status?.text).toBe("Cut 1 item");
    expect(state.history!.revision).toBe(0);
    expect(isAppDirty(state)).toBe(false);

    // Select Toolbar built-in row as paste target (folder).
    store.getState().selectRow("left", "toolbar_____");
    expect(store.getState().pasteClipboard()).toBe(true);
    state = store.getState();
    expect(state.clipboard.mode).toBeNull();
    expect(state.history!.present.nodes["dddddddddddd"].parentId).toBe("toolbar_____");
    expect(state.history!.present.nodes["toolbar_____"].children).toEqual([
      "eeeeeeeeeeee",
      "dddddddddddd",
    ]);
    expect(state.history!.present.nodes["menu________"].children).not.toContain(
      "dddddddddddd",
    );
    expect(state.view.panes.left.selection).toEqual(["dddddddddddd"]);
    expect(state.view.panes.left.cursorId).toBe("dddddddddddd");
    expect(state.history!.past[0].label).toBe("Paste");
    expect(state.status?.text).toBe("Pasted 1 item");
    expect(isAppDirty(state)).toBe(true);

    store.getState().undo();
    state = store.getState();
    expect(state.history!.present.nodes["dddddddddddd"].parentId).toBe("menu________");
    expect(state.history!.present.nodes["menu________"].children).toEqual([
      "aaaaaaaaaaaa",
      "ssssssssssss",
      "bbbbbbbbbbbb",
      "ffffffffffff",
      "dddddddddddd",
    ]);
    expect(state.view.panes.left.selection).toEqual(["toolbar_____"]);
    expect(state.view.panes.left.cursorId).toBe("toolbar_____");
    expect(state.clipboard.mode).toBeNull();
    expect(isAppDirty(state)).toBe(false);

    store.getState().redo();
    state = store.getState();
    expect(state.history!.present.nodes["toolbar_____"].children).toEqual([
      "eeeeeeeeeeee",
      "dddddddddddd",
    ]);
    expect(state.view.panes.left.selection).toEqual(["dddddddddddd"]);
    expect(state.view.panes.left.cursorId).toBe("dddddddddddd");
    expect(isAppDirty(state)).toBe(true);
  });

  it("uses the cursor (not selection) for paste target and expands the destination parent", async () => {
    const store = await openRichClipboardStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "aaaaaaaaaaaa");
    expect(store.getState().copySelection()).toBe(true);
    // Move cursor without changing selection to the Toolbar folder row.
    for (let i = 0; i < 5; i += 1) {
      store.getState().moveCursor("left", "down", { preserveSelection: true });
    }
    expect(store.getState().view.panes.left.cursorId).toBe("toolbar_____");
    expect(store.getState().view.panes.left.selection).toEqual(["aaaaaaaaaaaa"]);

    expect(store.getState().pasteClipboard()).toBe(true);
    const state = store.getState();
    const inserted = state.view.panes.left.selection;
    expect(inserted).toHaveLength(1);
    expect(state.history!.present.nodes["toolbar_____"].children).toEqual([
      "eeeeeeeeeeee",
      inserted[0],
    ]);
    expect(state.history!.present.nodes["menu________"].children).toHaveLength(5);
    expect(state.view.panes.left.cursorId).toBe(inserted[0]);
  });

  it("pastes copy at a leaf cursor's parent and reports cycle/no-target/D14 failures", async () => {
    const store = await openRichClipboardStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "aaaaaaaaaaaa");
    store.getState().copySelection();

    // Leaf cursor target = its parent folder.
    store.getState().toggleExpanded("left", "toolbar_____");
    store.getState().selectRow("left", "eeeeeeeeeeee");
    expect(store.getState().pasteClipboard()).toBe(true);
    let state = store.getState();
    const inserted = state.view.panes.left.selection[0];
    expect(state.history!.present.nodes["toolbar_____"].children).toEqual([
      "eeeeeeeeeeee",
      inserted,
    ]);

    // Copying a folder into itself is rejected and keeps the copy clipboard.
    store.getState().selectRow("left", "ffffffffffff");
    store.getState().copySelection();
    const folderClipboard = store.getState().clipboard;
    expect(store.getState().pasteClipboard()).toBe(false);
    state = store.getState();
    expect(state.status?.kind).toBe("error");
    expect(state.status?.text).toMatch(/Paste failed:.*itself|descendant/i);
    expect(state.clipboard).toBe(folderClipboard);

    // No cursor fails even when a clipboard exists.
    store.setState({
      view: {
        ...state.view,
        panes: {
          ...state.view.panes,
          left: { ...state.view.panes.left, cursorId: null },
        },
      },
    });
    expect(store.getState().pasteClipboard()).toBe(false);
    expect(store.getState().status?.text).toMatch(/No valid paste target/i);

    // D14: cutting the last child of a built-in and pasting elsewhere keeps cut clipboard.
    store.getState().toggleExpanded("left", "unfiled_____");
    store.getState().selectRow("left", "111111111111");
    store.getState().cutSelection();
    const cutClipboard = store.getState().clipboard;
    const historyBefore = store.getState().history;
    store.getState().selectRow("left", "toolbar_____");
    expect(store.getState().pasteClipboard()).toBe(false);
    state = store.getState();
    expect(state.status?.text).toMatch(/Paste failed:.*Other Bookmarks/);
    expect(state.clipboard).toBe(cutClipboard);
    expect(state.history).toBe(historyBefore);
  });

  it("invalidates and clears a cut clipboard after moves or undo removes a cut node; copy survives", async () => {
    const store = await openRichClipboardStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "dddddddddddd");
    store.getState().cutSelection();
    expect(store.getState().clipboard.mode).toBe("cut");

    // Moving the cut node via DnD changes its parent -> cut clipboard is cleared.
    const moved = store.getState().dropNodes(
      "move",
      ["dddddddddddd"],
      "left",
      "left",
      { zone: "into", targetId: "toolbar_____" },
    );
    expect(moved).toMatchObject({ ok: true, changed: true });
    expect(store.getState().clipboard.mode).toBeNull();

    // Copy clipboard snapshot survives an undo that removes a pasted copy.
    store.getState().selectRow("left", "aaaaaaaaaaaa");
    store.getState().copySelection();
    const copyClipboard = store.getState().clipboard;
    store.getState().selectRow("left", "toolbar_____");
    expect(store.getState().pasteClipboard()).toBe(true);
    const pastedId = store.getState().view.panes.left.selection[0];
    expect(store.getState().clipboard).toBe(copyClipboard);
    expect(store.getState().cutSelection()).toBe(true);
    expect(store.getState().clipboard.mode).toBe("cut");
    store.getState().undo();
    expect(store.getState().history!.present.nodes[pastedId]).toBeUndefined();
    expect(store.getState().clipboard.mode).toBeNull();
  });

  it("resets clipboard and history when another document opens", async () => {
    const store = await openStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "KqtHyRpn9LM4");
    store.getState().copySelection();
    store.getState().selectRow("left", "unfiled_____");
    store.getState().pasteClipboard();
    expect(store.getState().clipboard.mode).toBe("copy");
    expect(store.getState().history!.past.length).toBeGreaterThan(0);

    store.getState().loadOpenedFile(
      openedFile(JSON.stringify(createRichPlacesDoc()), "/virtual/rich.json"),
    );
    const state = store.getState();
    expect(state.clipboard.mode).toBeNull();
    expect(state.history!.past).toHaveLength(0);
    expect(state.history!.present.filePath).toBe("/virtual/rich.json");
    expect(isAppDirty(state)).toBe(false);
  });
});

describe("Milestone 6 context menu and folder sorting store actions", () => {
  async function openRichSortStore() {
    const provider = createFakeFileProvider({
      sampleContent: JSON.stringify(createRichPlacesDoc()),
    });
    const store = createAppStore(provider);
    await store.getState().openFile();
    return store;
  }

  it("sorts separator-delimited sections, keeps both pane views on guids and supports undo/redo", async () => {
    const store = await openRichSortStore();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().toggleExpanded("right", "menu________");
    store.getState().selectRow("left", "bbbbbbbbbbbb");
    store.getState().selectRow("right", "dddddddddddd");
    expect(store.getState().view.activePane).toBe("right");

    expect(
      store.getState().openContextMenu("left", "menu________", { x: 120, y: 80 }),
    ).toBe(true);
    expect(store.getState().contextMenu).toEqual({
      paneId: "left",
      targetId: "menu________",
      source: "pointer",
      position: { x: 120, y: 80 },
    });
    // Opening the menu does not change selection/cursor/active pane.
    expect(store.getState().view.panes.left.selection).toEqual(["bbbbbbbbbbbb"]);
    expect(store.getState().view.panes.left.cursorId).toBe("bbbbbbbbbbbb");
    expect(store.getState().view.panes.right.selection).toEqual(["dddddddddddd"]);
    expect(store.getState().view.panes.right.cursorId).toBe("dddddddddddd");
    expect(store.getState().view.activePane).toBe("right");

    expect(store.getState().sortFolder("menu________")).toBe(true);
    let state = store.getState();
    let doc = state.history!.present;
    expect(doc.nodes["menu________"].children).toEqual([
      "aaaaaaaaaaaa",
      "ssssssssssss",
      "ffffffffffff",
      "dddddddddddd",
      "bbbbbbbbbbbb",
    ]);
    expect(state.status?.text).toBe("Sorted 'Bookmarks Menu' — 4 items in 2 sections");
    expect(state.contextMenu).toBeNull();
    expect(state.history!.past).toHaveLength(1);
    expect(state.history!.past[0].label).toBe("Sort");
    expect(isAppDirty(state)).toBe(true);
    // Selection/cursor stay attached to the same guids in both panes.
    expect(state.view.panes.left.selection).toEqual(["bbbbbbbbbbbb"]);
    expect(state.view.panes.left.cursorId).toBe("bbbbbbbbbbbb");
    expect(state.view.panes.right.selection).toEqual(["dddddddddddd"]);
    expect(state.view.panes.right.cursorId).toBe("dddddddddddd");
    expect(state.view.activePane).toBe("right");
    expect(state.view.panes.left.expanded.has("menu________")).toBe(true);
    expect(state.view.panes.right.expanded.has("menu________")).toBe(true);
    // Only moved children and the folder get timestamp bumps.
    expect(doc.nodes["bbbbbbbbbbbb"].raw.lastModified).toBeGreaterThan(1000);
    expect(doc.nodes["dddddddddddd"].raw.lastModified).toBeGreaterThan(1000);
    expect(doc.nodes["ffffffffffff"].raw.lastModified).toBeGreaterThan(1000);
    expect(doc.nodes["menu________"].raw.lastModified).toBeGreaterThan(1000);
    expect(doc.nodes["aaaaaaaaaaaa"].raw.lastModified).toBe(1000);
    expect(doc.nodes["ssssssssssss"].raw.lastModified).toBe(1000);

    store.getState().undo();
    state = store.getState();
    doc = state.history!.present;
    expect(doc.nodes["menu________"].children).toEqual([
      "aaaaaaaaaaaa",
      "ssssssssssss",
      "bbbbbbbbbbbb",
      "ffffffffffff",
      "dddddddddddd",
    ]);
    expect(doc.nodes["bbbbbbbbbbbb"].raw.lastModified).toBe(1000);
    expect(doc.nodes["dddddddddddd"].raw.lastModified).toBe(1000);
    expect(state.view.panes.left.selection).toEqual(["bbbbbbbbbbbb"]);
    expect(state.view.panes.right.selection).toEqual(["dddddddddddd"]);
    expect(state.status?.text).toBe("Undo: Sort");
    expect(isAppDirty(state)).toBe(false);

    store.getState().redo();
    state = store.getState();
    expect(state.history!.present.nodes["menu________"].children[2]).toBe("ffffffffffff");
    expect(state.view.panes.left.cursorId).toBe("bbbbbbbbbbbb");
    expect(state.view.panes.right.cursorId).toBe("dddddddddddd");
    expect(state.status?.text).toBe("Redo: Sort");
    expect(isAppDirty(state)).toBe(true);
  });

  it("treats already-sorted/unsortable folders as no-ops and rejects invalid targets", async () => {
    const store = await openRichSortStore();
    store.getState().toggleExpanded("left", "menu________");
    expect(store.getState().sortFolder("menu________")).toBe(true);
    const sortedHistory = store.getState().history!;
    const sortedDoc = sortedHistory.present;
    const beforeTimestamps = Object.fromEntries(
      Object.values(sortedDoc.nodes).map((node) => [
        node.id,
        node.raw.lastModified,
      ]),
    );

    expect(store.getState().openContextMenu("left", "menu________", { x: 1, y: 2 })).toBe(true);
    expect(store.getState().sortFolder("menu________")).toBe(false);
    let state = store.getState();
    expect(state.status?.text).toBe("Already sorted");
    expect(state.contextMenu).toBeNull();
    expect(state.history).toBe(sortedHistory);
    for (const node of Object.values(state.history!.present.nodes)) {
      expect(node.raw.lastModified).toBe(beforeTimestamps[node.id]);
    }

    // Built-in root with one section member opens but is not sortable.
    expect(store.getState().openContextMenu("left", "unfiled_____", { x: 1, y: 2 })).toBe(true);
    expect(store.getState().sortFolder("unfiled_____")).toBe(false);
    expect(store.getState().status?.text).toBe("Already sorted");

    // Leaf target is rejected with an error status and closes the menu.
    expect(store.getState().openContextMenu("left", "aaaaaaaaaaaa", { x: 1, y: 2 })).toBe(false);
    expect(store.getState().contextMenu).toBeNull();
    expect(store.getState().sortFolder("aaaaaaaaaaaa")).toBe(false);
    state = store.getState();
    expect(state.status?.kind).toBe("error");
    expect(state.status?.text).toMatch(/Sort failed:.*Only folders/i);
    expect(state.history).toBe(sortedHistory);
  });

  it("opens context menus for visible folder cursor rows only and resets on file open", async () => {
    const store = await openRichSortStore();
    expect(store.getState().openContextMenuForCursor()).toBe(false); // no cursor
    expect(store.getState().contextMenu).toBeNull();

    // Collapsed menu hides nested folder rows.
    expect(store.getState().openContextMenu("left", "ffffffffffff", { x: 5, y: 5 })).toBe(false);
    store.getState().toggleExpanded("left", "menu________");
    expect(store.getState().openContextMenuForCursor()).toBe(false);
    store.getState().selectRow("left", "menu________");
    expect(store.getState().openContextMenuForCursor()).toBe(true);
    expect(store.getState().contextMenu).toEqual({
      paneId: "left",
      targetId: "menu________",
      source: "keyboard",
      position: null,
    });
    store.getState().selectRow("left", "aaaaaaaaaaaa");
    expect(store.getState().openContextMenuForCursor()).toBe(false); // leaf
    expect(store.getState().contextMenu?.targetId).toBe("menu________");
    store.getState().closeContextMenu();
    expect(store.getState().contextMenu).toBeNull();

    expect(store.getState().openContextMenu("left", "menu________", { x: 10, y: 10 })).toBe(true);
    store.getState().loadOpenedFile(
      openedFile(JSON.stringify(createRichPlacesDoc()), "/virtual/other.json"),
    );
    expect(store.getState().contextMenu).toBeNull();
  });
});

describe("Milestone 7 editing and repair store actions", () => {
  async function openRichEditStore() {
    const provider = createFakeFileProvider({
      sampleContent: JSON.stringify(createRichPlacesDoc()),
    });
    const store = createAppStore(provider);
    await store.getState().openFile();
    store.getState().toggleExpanded("left", "menu________");
    return store;
  }

  it("edits title/uri/tags with timestamps, history, undo/redo and no-op handling", async () => {
    const store = await openRichEditStore();
    store.getState().selectRow("left", "aaaaaaaaaaaa");
    const initialDoc = store.getState().history!.present;
    expect(initialDoc.nodes["aaaaaaaaaaaa"].raw.tags).toBe("work,alpha");

    const titleResult = store.getState().editNodeField(
      "aaaaaaaaaaaa",
      "title",
      "  New Title  ",
    );
    expect(titleResult).toMatchObject({ ok: true, changed: true });
    let state = store.getState();
    let doc = state.history!.present;
    // Title is never trimmed.
    expect(doc.nodes["aaaaaaaaaaaa"].raw.title).toBe("  New Title  ");
    expect(doc.nodes["aaaaaaaaaaaa"].raw.lastModified).toBeGreaterThan(1000);
    expect(doc.nodes["menu________"].raw.lastModified).toBeGreaterThan(1000);
    expect(state.history!.past).toHaveLength(1);
    expect(state.history!.past[0].label).toBe("Edit title");
    expect(state.status?.text).toBe("Updated title");
    expect(isAppDirty(state)).toBe(true);
    expect(state.view.panes.left.selection).toEqual(["aaaaaaaaaaaa"]);

    const uriResult = store.getState().editNodeField(
      "aaaaaaaaaaaa",
      "uri",
      "https://example.org/changed",
    );
    expect(uriResult).toMatchObject({ ok: true, changed: true });
    expect(store.getState().history!.past[1].label).toBe("Edit URI");
    expect(store.getState().history!.present.nodes["aaaaaaaaaaaa"].raw.uri).toBe(
      "https://example.org/changed",
    );

    const tagsResult = store.getState().editNodeField("aaaaaaaaaaaa", "tags", [
      "zeta",
      "alpha",
    ]);
    expect(tagsResult).toMatchObject({ ok: true, changed: true });
    expect(store.getState().history!.past[2].label).toBe("Edit tags");
    expect(store.getState().history!.present.nodes["aaaaaaaaaaaa"].raw.tags).toBe(
      "alpha,zeta",
    );

    // Committing identical values is a no-op: no history/timestamps change.
    const historyBefore = store.getState().history!;
    const docBefore = historyBefore.present;
    const noOp = store.getState().editNodeField(
      "aaaaaaaaaaaa",
      "title",
      "  New Title  ",
    );
    expect(noOp).toMatchObject({ ok: true, changed: false, noOp: true });
    expect(store.getState().history).toBe(historyBefore);
    expect(store.getState().history!.present).toBe(docBefore);

    // Removing all tags deletes the tags key.
    expect(
      store.getState().editNodeField("aaaaaaaaaaaa", "tags", []),
    ).toMatchObject({ ok: true, changed: true });
    expect(store.getState().history!.present.nodes["aaaaaaaaaaaa"].raw.tags).toBeUndefined();
    expect(
      Object.prototype.hasOwnProperty.call(
        store.getState().history!.present.nodes["aaaaaaaaaaaa"].raw,
        "tags",
      ),
    ).toBe(false);

    // Undo/redo restores content and selection/cursor to the edit time.
    store.getState().selectRow("left", "dddddddddddd");
    store.getState().undo();
    state = store.getState();
    expect(state.history!.present.nodes["aaaaaaaaaaaa"].raw.tags).toBe("alpha,zeta");
    expect(state.view.panes.left.selection).toEqual(["aaaaaaaaaaaa"]);
    expect(state.view.panes.left.cursorId).toBe("aaaaaaaaaaaa");
    expect(state.status?.text).toBe("Undo: Edit tags");
    store.getState().undo();
    expect(store.getState().history!.present.nodes["aaaaaaaaaaaa"].raw.tags).toBe(
      "work,alpha",
    );
    expect(store.getState().history!.present.nodes["aaaaaaaaaaaa"].raw.uri).toBe(
      "https://example.org/changed",
    );
    store.getState().undo();
    expect(store.getState().history!.present.nodes["aaaaaaaaaaaa"].raw.uri).toBe(
      "https://example.com/zebra",
    );
    expect(store.getState().history!.present.nodes["aaaaaaaaaaaa"].raw.title).toBe(
      "  New Title  ",
    );
    store.getState().redo();
    expect(store.getState().history!.present.nodes["aaaaaaaaaaaa"].raw.uri).toBe(
      "https://example.org/changed",
    );
    expect(store.getState().status?.text).toBe("Redo: Edit URI");
  });

  it("rejects invalid/read-only edits and returns soft warnings", async () => {
    const store = await openRichEditStore();
    store.getState().selectRow("left", "aaaaaaaaaaaa");
    const historyBefore = store.getState().history!;
    const docBefore = historyBefore.present;

    const badUri = store.getState().editNodeField("aaaaaaaaaaaa", "uri", "not a uri");
    expect(badUri.ok).toBe(false);
    expect(badUri.changed).toBe(false);
    expect(badUri.error).toMatch(/scheme|whitespace/i);
    expect(store.getState().history).toBe(historyBefore);
    expect(store.getState().history!.present).toBe(docBefore);

    const badTags = store.getState().editNodeField("aaaaaaaaaaaa", "tags", ["a", "a"]);
    expect(badTags.ok).toBe(false);
    expect(badTags.error).toMatch(/duplicate/i);
    expect(store.getState().history).toBe(historyBefore);

    const locked = store.getState().editNodeField("menu________", "title", "X");
    expect(locked.ok).toBe(false);
    expect(locked.error).toMatch(/read-only/i);
    expect(store.getState().history).toBe(historyBefore);

    const longTitle = "x".repeat(4097);
    const warnedTitle = store.getState().editNodeField(
      "aaaaaaaaaaaa",
      "title",
      longTitle,
    );
    expect(warnedTitle.ok).toBe(true);
    expect(warnedTitle.changed).toBe(true);
    expect(warnedTitle.warning).toMatch(/very long/i);
    expect(store.getState().status?.kind).toBe("warning");
    expect(store.getState().status?.text).toContain("warning");

    const warnedUri = store.getState().editNodeField(
      "aaaaaaaaaaaa",
      "uri",
      "ftp://example.com/file",
    );
    expect(warnedUri.ok).toBe(true);
    expect(warnedUri.warning).toMatch(/uncommon/i);
    expect(store.getState().status?.kind).toBe("warning");
  });

  it("blocks Save As while a pending editor error exists and focuses the field", async () => {
    const provider = createFakeFileProvider({
      sampleContent: JSON.stringify(createRichPlacesDoc()),
    });
    const store = createAppStore(provider);
    await store.getState().openFile();
    store.getState().selectRow("left", "menu________");
    // Expand menu so the bookmark row is visible/selectable.
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "aaaaaaaaaaaa");

    store.getState().setPendingEditorError({
      nodeId: "aaaaaaaaaaaa",
      field: "uri",
      error: "URI must have a scheme and contain no whitespace.",
    });
    await store.getState().saveAsCopy();
    expect(provider.debug.saved).toHaveLength(0);
    expect(store.getState().status?.kind).toBe("error");
    expect(store.getState().status?.text).toMatch(/Save As blocked: fix invalid uri/i);
    expect(store.getState().focusFieldRequest).toMatchObject({
      nodeId: "aaaaaaaaaaaa",
      field: "uri",
    });

    store.getState().setPendingEditorError(null);
    await store.getState().saveAsCopy();
    expect(provider.debug.saved).toHaveLength(1);
  });

  it("applies explicit repairs and targeted raw edits with undo/redo and projects when clean", async () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    delete bm.guid;
    delete bm.id;
    bm.uri = "not a uri";
    bm.tags = "a,,b";
    const store = createAppStore(createFakeFileProvider());
    store.getState().loadOpenedFile({
      path: "/virtual/broken.json",
      content: JSON.stringify(doc),
      fingerprint: { size: 10, mtime: "2026-12-26T12:00:00Z", sha256: "f".repeat(64) },
    });
    let state = store.getState();
    expect(state.repair).not.toBeNull();
    expect(state.history).toBeNull();
    expect(state.repair!.selectedOccId).toBeTruthy();
    const occId = state.repair!.selectedOccId!;
    const initialErrorCodes = state.repair!.validation.errors.map((issue) => issue.code);
    expect(initialErrorCodes).toEqual(
      expect.arrayContaining(["missing-guid", "missing-id", "invalid-uri", "invalid-tags"]),
    );
    const initialErrorCount = state.repair!.validation.errors.length;
    expect(state.persistentStatus).toBe(`Repair mode — ${initialErrorCount} errors`);

    const guidOffer = state.repair!.validation.repairOffers.find(
      (offer) => offer.kind === "synthesize-missing-guid" && offer.occId === occId,
    )!;
    expect(store.getState().applyRepairOffer(guidOffer.id)).toBe(true);
    state = store.getState();
    expect(state.repair!.validation.errors.map((e) => e.code)).not.toContain("missing-guid");
    expect(state.repair!.past).toHaveLength(1);
    expect(state.repair!.past[0].label).toMatch(/guid/i);
    expect(state.persistentStatus).toBe(
      `Repair mode — ${state.repair!.validation.errors.length} errors`,
    );

    store.getState().undo();
    state = store.getState();
    expect(state.repair!.validation.errors.map((e) => e.code)).toContain("missing-guid");
    expect(state.repair!.past).toHaveLength(0);
    expect(state.repair!.future).toHaveLength(1);
    expect(state.status?.text).toMatch(/^Undo:/);
    store.getState().redo();
    state = store.getState();
    expect(state.repair!.validation.errors.map((e) => e.code)).not.toContain("missing-guid");
    expect(state.repair!.future).toHaveLength(0);

    const uriFix = store.getState().editRawField(occId, "uri", "https://fixed.example/");
    expect(uriFix).toMatchObject({ ok: true, changed: true });
    state = store.getState();
    expect(state.repair!.validation.errors.map((e) => e.code)).not.toContain("invalid-uri");

    const badFix = store.getState().editRawField(occId, "uri", "still not a uri");
    expect(badFix.ok).toBe(false);
    expect(store.getState().repair!.past).toHaveLength(2);

    const tagsFix = store.getState().editRawField(occId, "tags", ["a", "b"]);
    expect(tagsFix).toMatchObject({ ok: true, changed: true });
    expect(store.getState().repair!.validation.errors.map((e) => e.code)).not.toContain(
      "invalid-tags",
    );
    // Exact same normalized value is a no-op.
    const noOp = store.getState().editRawField(occId, "tags", ["b", "a"]);
    expect(noOp).toMatchObject({ ok: true, changed: false, noOp: true });
    expect(store.getState().repair!.past).toHaveLength(3);

    const titleFix = store.getState().editRawField(occId, "title", "Fixed Title");
    expect(titleFix).toMatchObject({ ok: true, changed: true });
    expect(store.getState().repair!.past).toHaveLength(4);
    const view = describeRawOccurrenceForInspector(store.getState().repair!.raw, occId);
    expect(view?.titleValue).toBe("Fixed Title");

    // Remove tags entirely (targeted delete) still leaves missing-id.
    const clearTags = store.getState().editRawField(occId, "tags", []);
    expect(clearTags).toMatchObject({ ok: true, changed: true });
    expect(getRawOccurrenceFieldValueForTest(store.getState().repair!.raw, occId, "tags")).toBeUndefined();

    const idOffer = store.getState().repair!.validation.repairOffers.find(
      (offer) => offer.kind === "synthesize-missing-id" && offer.occId === occId,
    )!;
    expect(store.getState().applyRepairOffer(idOffer.id)).toBe(true);
    state = store.getState();
    expect(state.repair).toBeNull();
    expect(state.history).not.toBeNull();
    expect(state.history!.present.filePath).toBe("/virtual/broken.json");
    expect(state.history!.present.validation.errors).toEqual([]);
    expect(state.persistentStatus).toBeNull();
    expect(state.clipboard.mode).toBeNull();
    expect(state.status?.text).toContain("Repair complete");
    const repaired = Object.values(state.history!.present.nodes).find(
      (node) => node.raw.title === "Fixed Title",
    )!;
    expect(repaired.raw.uri).toBe("https://fixed.example/");
    expect(repaired.raw.tags).toBeUndefined();
    expect(typeof repaired.raw.guid).toBe("string");
    expect(Object.keys(state.history!.present.nodes)).toHaveLength(9);
    expect(state.history!.past).toHaveLength(0);
  });
});

import {
  describeRawOccurrenceForInspector,
  getRawOccurrenceFieldValue as getRawOccurrenceFieldValueForTest,
} from "../schema/places/adapter";

describe("Milestone 8 file lifecycle store actions", () => {
  async function openEditableStore(provider = createFakeFileProvider()) {
    const store = createAppStore(provider);
    await store.getState().openFile();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "KqtHyRpn9LM4");
    return { store, provider };
  }

  it("saves same-path with normalized bytes, backup once, fingerprint update and saved-revision dirty tracking", async () => {
    const { store, provider } = await openEditableStore();
    expect(store.getState().editNodeField("KqtHyRpn9LM4", "title", "Edited").ok).toBe(true);
    expect(isAppDirty(store.getState())).toBe(true);

    expect(await store.getState().saveDocument()).toBe(true);
    expect(provider.debug.saved).toHaveLength(1);
    expect(provider.debug.saved[0].path).toBe(FAKE_SAMPLE_PATH);
    const savedDoc = JSON.parse(provider.debug.saved[0].content) as Record<string, unknown>;
    expect(
      ((savedDoc.children as Record<string, unknown>[])[0].children as Record<string, unknown>[])[0]
        .title,
    ).toBe("Edited");
    expect(store.getState().history!.savedRevision).toBe(1);
    expect(isAppDirty(store.getState())).toBe(false);
    expect(store.getState().status?.text).toBe(`Saved ${FAKE_SAMPLE_PATH}`);
    expect(provider.debug.backups).toHaveLength(1);
    expect(provider.debug.backups[0].sourcePath).toBe(FAKE_SAMPLE_PATH);
    expect(provider.debug.backups[0].content).toBe(MINIMAL_PLACES_BACKUP_JSON);

    // Clean Save is a no-op (no provider write, no extra backup).
    expect(store.getState().history).toBeTruthy();
    expect(await store.getState().saveDocument()).toBe(false);
    expect(provider.debug.saved).toHaveLength(1);
    expect(provider.debug.backups).toHaveLength(1);

    // Undo back past saved marks dirty; redo returns clean.
    store.getState().undo();
    expect(isAppDirty(store.getState())).toBe(true);
    store.getState().redo();
    expect(isAppDirty(store.getState())).toBe(false);

    // New edit after undo advances revision, marks dirty, and saves again without extra backup.
    store.getState().undo();
    expect(
      store.getState().editNodeField("KqtHyRpn9LM4", "title", "Branch").ok,
    ).toBe(true);
    expect(isAppDirty(store.getState())).toBe(true);
    expect(await store.getState().saveDocument()).toBe(true);
    expect(provider.debug.saved).toHaveLength(2);
    expect(provider.debug.backups).toHaveLength(1);
    expect(JSON.parse(provider.debug.saved[1].content).children[0].children[0].title).toBe(
      "Branch",
    );
    expect(isAppDirty(store.getState())).toBe(false);
  });

  it("handles external-change conflicts on Save via cancel, overwrite and reload", async () => {
    const { store, provider } = await openEditableStore();
    store.getState().editNodeField("KqtHyRpn9LM4", "title", "Our Edit");
    const external = JSON.stringify(createRichPlacesDoc());
    provider.debug.writeExternalContent(FAKE_SAMPLE_PATH, external);

    expect(await store.getState().saveDocument()).toBe(false);
    expect(provider.debug.saved).toHaveLength(0);
    expect(provider.debug.backups).toHaveLength(0);
    expect(store.getState().saveConflict).toMatchObject({
      kind: "external-change",
      intent: "save",
      path: FAKE_SAMPLE_PATH,
    });
    expect(isAppDirty(store.getState())).toBe(true);

    await store.getState().resolveSaveConflict("cancel");
    expect(store.getState().saveConflict).toBeNull();
    expect(provider.debug.saved).toHaveLength(0);
    expect(isAppDirty(store.getState())).toBe(true);

    expect(await store.getState().saveDocument()).toBe(false);
    await store.getState().resolveSaveConflict("overwrite");
    expect(store.getState().saveConflict).toBeNull();
    expect(provider.debug.saved).toHaveLength(1);
    expect(provider.debug.backups).toHaveLength(1);
    expect(provider.debug.backups[0].content).toBe(external);
    expect(isAppDirty(store.getState())).toBe(false);
    expect(provider.debug.readFile(FAKE_SAMPLE_PATH)).toBe(
      provider.debug.saved[0].content,
    );

    // Separately, choosing Reload replaces the document with the on-disk version.
    const reloadCase = await openEditableStore();
    reloadCase.store
      .getState()
      .editNodeField("KqtHyRpn9LM4", "title", "Will Be Discarded");
    reloadCase.provider.debug.writeExternalContent(FAKE_SAMPLE_PATH, external);
    expect(await reloadCase.store.getState().saveDocument()).toBe(false);
    await reloadCase.store.getState().resolveSaveConflict("reload");
    const reloaded = reloadCase.store.getState();
    expect(reloaded.saveConflict).toBeNull();
    expect(reloaded.unsavedPrompt).toBeNull();
    expect(isAppDirty(reloaded)).toBe(false);
    expect(reloaded.status?.text).toContain(`Opened ${FAKE_SAMPLE_PATH}`);
    expect(reloaded.history!.present.nodes["KqtHyRpn9LM4"]).toBeUndefined(); // rich fixture has no Kqt
    expect(reloaded.history!.present.nodes["aaaaaaaaaaaa"].raw.title).toBe("Zebra");
    expect(reloadCase.provider.debug.openedPaths).toHaveLength(2);
  });

  it("Save As writes clean files, updates path/fingerprint, and confirms overwrite with backup", async () => {
    const { store, provider } = await openEditableStore();
    expect(await store.getState().saveAsCopy()).toBe(true);
    expect(provider.debug.saved).toHaveLength(1);
    expect(provider.debug.saved[0].path).toBe(FAKE_COPY_PATH);
    expect(provider.debug.backups).toHaveLength(0);
    expect(store.getState().history!.present.filePath).toBe(FAKE_COPY_PATH);
    expect(isAppDirty(store.getState())).toBe(false);
    expect(store.getState().status?.text).toContain("Saved 2-space indented copy");

    store.getState().editNodeField("KqtHyRpn9LM4", "title", "Copy Edit");
    expect(isAppDirty(store.getState())).toBe(true);
    const existingPath = "/virtual/existing.json";
    provider.debug.writeExternalContent(existingPath, '{"existing":true}');
    provider.debug.setNextSavePath(existingPath);

    expect(await store.getState().saveAsCopy()).toBe(false);
    expect(provider.debug.saved).toHaveLength(1);
    expect(store.getState().saveConflict).toMatchObject({
      kind: "target-exists",
      intent: "saveAs",
      path: existingPath,
    });
    await store.getState().resolveSaveConflict("cancel");
    expect(store.getState().saveConflict).toBeNull();
    expect(store.getState().history!.present.filePath).toBe(FAKE_COPY_PATH);
    expect(isAppDirty(store.getState())).toBe(true);

    expect(await store.getState().saveAsCopy()).toBe(false);
    await store.getState().resolveSaveConflict("overwrite");
    expect(store.getState().saveConflict).toBeNull();
    expect(provider.debug.saved).toHaveLength(2);
    expect(provider.debug.saved[1].path).toBe(existingPath);
    expect(provider.debug.backups).toHaveLength(1);
    expect(provider.debug.backups[0]).toMatchObject({
      sourcePath: existingPath,
      content: '{"existing":true}',
    });
    expect(store.getState().history!.present.filePath).toBe(existingPath);
    expect(isAppDirty(store.getState())).toBe(false);
    expect(store.getState().status?.text).toContain(`Saved 2-space indented copy to ${existingPath}`);

    // Canceling the native Save As path chooser writes nothing.
    provider.chooseSavePath = async () => null;
    expect(await store.getState().saveAsCopy()).toBe(false);
    expect(store.getState().status?.text).toBe("Save cancelled");
    expect(provider.debug.saved).toHaveLength(2);
  });

  it("keeps dirty state and original file when the save service fails", async () => {
    const { store, provider } = await openEditableStore();
    store.getState().editNodeField("KqtHyRpn9LM4", "title", "Kept Dirty");
    provider.saveDocument = async () => {
      throw new Error("create mandatory backup before saving: injected failure");
    };
    expect(await store.getState().saveDocument()).toBe(false);
    expect(store.getState().status?.kind).toBe("error");
    expect(store.getState().status?.text).toMatch(/Save failed:.*backup/i);
    expect(isAppDirty(store.getState())).toBe(true);
    expect(provider.debug.saved).toHaveLength(0);
    expect(store.getState().saveConflict).toBeNull();
  });

  it("prompts Save/Discard/Cancel before opening another file or quitting", async () => {
    const { store, provider } = await openEditableStore();
    store.getState().editNodeField("KqtHyRpn9LM4", "title", "Dirty");
    expect(provider.debug.openedPaths).toHaveLength(1);

    await store.getState().openFile();
    expect(store.getState().unsavedPrompt).toEqual({
      action: "open",
      fileName: "bookmarks-2026-12-26.json",
    });
    expect(provider.debug.openedPaths).toHaveLength(1);
    await store.getState().resolveUnsavedPrompt("cancel");
    expect(store.getState().unsavedPrompt).toBeNull();
    expect(isAppDirty(store.getState())).toBe(true);

    await store.getState().openFile();
    expect(store.getState().unsavedPrompt?.action).toBe("open");
    await store.getState().resolveUnsavedPrompt("discard");
    expect(store.getState().unsavedPrompt).toBeNull();
    expect(provider.debug.openedPaths).toHaveLength(2);
    expect(isAppDirty(store.getState())).toBe(false);
    expect(store.getState().status?.text).toContain(`Opened ${FAKE_SAMPLE_PATH}`);

    // Save branch performs same-path save and then completes the pending action.
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "KqtHyRpn9LM4");
    store.getState().editNodeField("KqtHyRpn9LM4", "title", "Saved Before Open");
    await store.getState().openFile();
    expect(store.getState().unsavedPrompt?.action).toBe("open");
    await store.getState().resolveUnsavedPrompt("save");
    expect(provider.debug.saved).toHaveLength(1);
    expect(JSON.parse(provider.debug.saved[0].content).children[0].children[0].title).toBe(
      "Saved Before Open",
    );
    expect(store.getState().unsavedPrompt).toBeNull();
    expect(provider.debug.openedPaths).toHaveLength(3);
    expect(store.getState().status?.text).toContain(`Opened ${FAKE_SAMPLE_PATH}`);
    expect(isAppDirty(store.getState())).toBe(false);

    // Quit prompts when dirty; Discard completes in fake mode.
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "KqtHyRpn9LM4");
    store.getState().editNodeField("KqtHyRpn9LM4", "title", "Dirty Quit");
    store.getState().quitApp();
    expect(store.getState().unsavedPrompt?.action).toBe("quit");
    expect(store.getState().status?.text).not.toBe("Quit requested");
    await store.getState().resolveUnsavedPrompt("cancel");
    expect(store.getState().unsavedPrompt).toBeNull();
    store.getState().quitApp();
    expect(store.getState().unsavedPrompt?.action).toBe("quit");
    await store.getState().resolveUnsavedPrompt("discard");
    expect(store.getState().unsavedPrompt).toBeNull();
    expect(store.getState().status?.text).toBe("Quit requested");
  });
});


describe("preferences store state", () => {
  it("defaults to 14px/system/indented before loading", () => {
    const store = createAppStore(createFakeFileProvider());
    expect(store.getState().preferences).toEqual(DEFAULT_PREFERENCES);
    expect(store.getState().preferences.appearance.fontSize).toBe(14);
    expect(store.getState().preferences.appearance.theme).toBe("system");
    expect(store.getState().preferences.save.format).toBe("indented");
    expect(store.getState().preferencesOpen).toBe(false);
    expect(store.getState().preferencesError).toBeNull();
  });

  it("loads persisted preferences, preserving the reserved theme value", async () => {
    const provider = createFakeFileProvider();
    provider.debug.seedPreferences(
      JSON.stringify({
        version: 1,
        appearance: { fontSize: 18, theme: "dark" },
        save: { format: "linearized" },
      }),
    );
    const store = createAppStore(provider);
    await store.getState().loadPreferences();
    const state = store.getState();
    expect(state.preferencesLoaded).toBe(true);
    expect(state.preferences).toEqual({
      version: 1,
      appearance: { fontSize: 18, theme: "dark" },
      save: { format: "linearized" },
    });
    expect(state.status).toBeNull();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("falls back to defaults with a non-blocking warning on malformed or failed reads", async () => {
    const malformedProvider = createFakeFileProvider();
    malformedProvider.debug.seedPreferences("{not json");
    const malformed = createAppStore(malformedProvider);
    await malformed.getState().loadPreferences();
    expect(malformed.getState().preferences).toEqual(DEFAULT_PREFERENCES);
    expect(malformed.getState().preferencesLoaded).toBe(true);
    expect(malformed.getState().status?.text).toBe(
      "Preferences could not be read; using defaults.",
    );
    expect(malformed.getState().status?.kind).toBe("warning");

    const failingProvider = {
      ...createFakeFileProvider(),
      loadPreferences: async () => {
        throw new Error("read failure");
      },
    };
    const failing = createAppStore(failingProvider);
    await failing.getState().loadPreferences();
    expect(failing.getState().preferences).toEqual(DEFAULT_PREFERENCES);
    expect(failing.getState().status?.text).toBe(
      "Preferences could not be read; using defaults.",
    );
    expect(failing.getState().status?.kind).toBe("warning");
  });

  it("persists font-size, theme and save-format changes without touching history or dirty state", async () => {
    const provider = createFakeFileProvider();
    const store = await openStore(provider);
    const historyBefore = store.getState().history;
    expect(isAppDirty(store.getState())).toBe(false);

    await store.getState().setFontSize(16);
    expect(store.getState().preferences.appearance.fontSize).toBe(16);
    expect(JSON.parse(provider.debug.readPreferences()!) as Preferences).toMatchObject({
      appearance: { fontSize: 16, theme: "system" },
      save: { format: "indented" },
    });

    await store.getState().setTheme("dark");
    expect(store.getState().preferences.appearance.theme).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(JSON.parse(provider.debug.readPreferences()!) as Preferences).toMatchObject({
      appearance: { fontSize: 16, theme: "dark" },
      save: { format: "indented" },
    });

    await store.getState().setSaveFormat("linearized");
    expect(store.getState().preferences.save.format).toBe("linearized");
    expect(store.getState().preferences.appearance.fontSize).toBe(16);
    expect(store.getState().history).toBe(historyBefore);
    expect(isAppDirty(store.getState())).toBe(false);
    expect(store.getState().history?.past).toHaveLength(0);
    expect(provider.debug.readPreferences()).toBe(
      serializePreferences(store.getState().preferences),
    );

    // No-op changes do not write again.
    const savedBefore = provider.debug.readPreferences();
    await store.getState().setFontSize(16);
    await store.getState().setTheme("dark");
    await store.getState().setSaveFormat("linearized");
    expect(provider.debug.readPreferences()).toBe(savedBefore);

    await store.getState().setTheme("light");
    expect(store.getState().preferences.appearance.theme).toBe("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(store.getState().history).toBe(historyBefore);
    expect(isAppDirty(store.getState())).toBe(false);
  });

  it("keeps applied values on persistence failure and clears the error on later success", async () => {
    const provider = createFakeFileProvider();
    const store = createAppStore(provider);
    provider.debug.failNextPreferencesSave();
    await store.getState().setFontSize(18);
    expect(store.getState().preferences.appearance.fontSize).toBe(18);
    expect(store.getState().preferencesError).toContain("Could not save preferences");
    expect(store.getState().status?.kind).toBe("error");
    expect(provider.debug.readPreferences()).toBeNull();

    await store.getState().setFontSize(16);
    expect(store.getState().preferences.appearance.fontSize).toBe(16);
    expect(store.getState().preferencesError).toBeNull();
    expect(store.getState().status).toBeNull();
    expect(JSON.parse(provider.debug.readPreferences()!).appearance.fontSize).toBe(16);
  });

  it("applies font size and row height CSS variables on load and change", async () => {
    const provider = createFakeFileProvider();
    provider.debug.seedPreferences(
      JSON.stringify({
        version: 1,
        appearance: { fontSize: 13, theme: "system" },
        save: { format: "indented" },
      }),
    );
    const store = createAppStore(provider);
    expect(document.documentElement.style.getPropertyValue("--font-size-ui")).toBe("14px");
    expect(document.documentElement.style.getPropertyValue("--row-height")).toBe("26px");

    await store.getState().loadPreferences();
    expect(store.getState().preferences.appearance.fontSize).toBe(13);
    expect(document.documentElement.style.getPropertyValue("--font-size-ui")).toBe("13px");
    expect(document.documentElement.style.getPropertyValue("--row-height")).toBe("24px");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    await store.getState().setFontSize(18);
    expect(document.documentElement.style.getPropertyValue("--font-size-ui")).toBe("18px");
    expect(document.documentElement.style.getPropertyValue("--row-height")).toBe("33px");

    await store.getState().setTheme("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    await store.getState().setTheme("system");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    await store.getState().setFontSize(12);
    expect(document.documentElement.style.getPropertyValue("--font-size-ui")).toBe("12px");
    expect(document.documentElement.style.getPropertyValue("--row-height")).toBe("22px");
  });

  it("serializes overlapping preference writes in order", async () => {
    const provider = createFakeFileProvider();
    const store = createAppStore(provider);
    const first = store.getState().setFontSize(12);
    const second = store.getState().setSaveFormat("linearized");
    const third = store.getState().setFontSize(18);
    await Promise.all([first, second, third]);
    const saved = JSON.parse(provider.debug.readPreferences()!) as Preferences;
    expect(saved.appearance.fontSize).toBe(18);
    expect(saved.save.format).toBe("linearized");
  });

  it("preserves preferences across document open and repair transitions", async () => {
    const provider = createFakeFileProvider();
    provider.debug.seedPreferences(
      JSON.stringify({
        version: 1,
        appearance: { fontSize: 18, theme: "system" },
        save: { format: "linearized" },
      }),
    );
    const store = createAppStore(provider);
    await store.getState().loadPreferences();
    await store.getState().openFile();
    expect(store.getState().preferences.appearance.fontSize).toBe(18);
    expect(store.getState().preferences.save.format).toBe("linearized");

    const doc = cloneJson(MINIMAL_PLACES_BACKUP) as Record<string, unknown>;
    const menu = findChild(doc, "menu________")!;
    delete (menu.children as Record<string, unknown>[])[0].guid;
    store.getState().loadOpenedFile(openedFile(JSON.stringify(doc), "/virtual/broken.json"));
    expect(store.getState().repair).not.toBeNull();
    expect(store.getState().preferences.appearance.fontSize).toBe(18);
    expect(store.getState().preferences.save.format).toBe("linearized");

    store.getState().loadOpenedFile(openedFile(MINIMAL_PLACES_BACKUP_JSON, "/virtual/good.json"));
    expect(store.getState().preferences.appearance.fontSize).toBe(18);
    expect(store.getState().preferences.save.format).toBe("linearized");
  });
});

describe("save format preference integration", () => {
  it("Save As uses the current format and format-aware status text", async () => {
    const provider = createFakeFileProvider();
    const store = await openStore(provider);
    const doc = store.getState().history!.present;

    await store.getState().setSaveFormat("linearized");
    provider.debug.setNextSavePath("/virtual/linear.json");
    await store.getState().saveAsCopy();
    expect(provider.debug.saved).toHaveLength(1);
    expect(provider.debug.saved[0].path).toBe("/virtual/linear.json");
    const linearContent = provider.debug.saved[0].content;
    expect(linearContent).toBe(
      serializeCandidate(buildNormalizedCandidate(doc), "linearized"),
    );
    expect(linearContent.endsWith("\n")).toBe(true);
    expect(linearContent.slice(0, -1)).not.toContain("\n");
    expect(store.getState().status?.text).toBe(
      "Saved linearized copy to /virtual/linear.json",
    );

    await store.getState().setSaveFormat("indented");
    provider.debug.setNextSavePath("/virtual/indented.json");
    await store.getState().saveAsCopy();
    expect(provider.debug.saved).toHaveLength(2);
    expect(provider.debug.saved[1].content).toBe(
      `${JSON.stringify(buildNormalizedCandidate(doc), null, 2)}\n`,
    );
    expect(store.getState().status?.text).toBe(
      "Saved 2-space indented copy to /virtual/indented.json",
    );
  });

  it("same-path Save uses the chosen format and clean Save stays a no-op", async () => {
    const provider = createFakeFileProvider();
    const store = await openStore(provider);
    store.getState().editNodeField("KqtHyRpn9LM4", "title", "Linearized edit");
    await store.getState().setSaveFormat("linearized");
    expect(provider.debug.saved).toHaveLength(0);
    expect(await store.getState().saveDocument()).toBe(true);
    expect(provider.debug.saved).toHaveLength(1);
    expect(provider.debug.saved[0].content.endsWith("\n")).toBe(true);
    expect(provider.debug.saved[0].content.slice(0, -1)).not.toContain("\n");
    expect(store.getState().status?.text).toBe(
      `Saved ${FAKE_SAMPLE_PATH}`,
    );
    expect(isAppDirty(store.getState())).toBe(false);

    // Changing format on a clean document does not write; Save remains a no-op.
    await store.getState().setSaveFormat("indented");
    expect(provider.debug.saved).toHaveLength(1);
    expect(await store.getState().saveDocument()).toBe(false);
    expect(provider.debug.saved).toHaveLength(1);

    store.getState().editNodeField("KqtHyRpn9LM4", "title", "Indented edit");
    expect(await store.getState().saveDocument()).toBe(true);
    expect(provider.debug.saved).toHaveLength(2);
    expect(provider.debug.saved[1].content).toBe(
      `${JSON.stringify(
        buildNormalizedCandidate(store.getState().history!.present),
        null,
        2,
      )}\n`,
    );
    expect(store.getState().status?.text).toBe(`Saved ${FAKE_SAMPLE_PATH}`);
  });

  it("retains the prepared linearized format across Save As conflict resolution", async () => {
    const provider = createFakeFileProvider();
    const store = await openStore(provider);
    await store.getState().setSaveFormat("linearized");
    const existingPath = "/virtual/existing.json";
    provider.debug.writeExternalContent(existingPath, '{"existing":true}\n');
    provider.debug.setNextSavePath(existingPath);

    await store.getState().saveAsCopy();
    const conflict = store.getState().saveConflict;
    expect(conflict).not.toBeNull();
    expect(conflict?.format).toBe("linearized");
    expect(conflict?.kind).toBe("target-exists");
    // Changing the preference while the conflict is pending must not change
    // the format used for the already-prepared pending content/message.
    await store.getState().setSaveFormat("indented");
    await store.getState().resolveSaveConflict("overwrite");
    expect(provider.debug.saved).toHaveLength(1);
    expect(provider.debug.saved[0].content.slice(0, -1)).not.toContain("\n");
    expect(store.getState().status?.text).toBe(
      `Saved linearized copy to ${existingPath}`,
    );
  });
});
