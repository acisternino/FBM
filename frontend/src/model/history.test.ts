import { describe, expect, it } from "vitest";
import type { DocumentState, OperationEnv } from "./types";
import { loadPlacesBackup, serializeDocument } from "../schema/places/adapter";
import { createOperationEnv } from "../schema/places/identity";
import { createRichPlacesDoc } from "../schema/places/fixtures/builders";
import { copyNodes, deleteNodes, editNode, moveNodes } from "./operations";
import { sortFolder, createTitleComparator } from "./sort";
import {
  canRedo,
  canUndo,
  commitHistory,
  createHistory,
  isHistoryDirty,
  markHistorySaved,
  redoHistory,
  undoHistory,
  type ViewFocus,
} from "./history";

function richState(): DocumentState {
  const loaded = loadPlacesBackup(JSON.stringify(createRichPlacesDoc()));
  if (loaded.status !== "ok") throw new Error("rich fixture should load");
  return loaded.document;
}

function makeEnv(state: DocumentState, now: number, prefix = "h"): OperationEnv {
  let counter = 0;
  return createOperationEnv({
    now: () => now,
    nextId: state.nextId,
    guidGenerator: () => `${prefix}${String((counter += 1)).padStart(11, "0")}`,
  });
}

function view(selection: string[], cursorId: string | null): ViewFocus {
  return {
    activePane: "left",
    panes: {
      left: { selection, cursorId },
      right: { selection: ["mobile______"], cursorId: "mobile______" },
    },
  };
}

describe("undo/redo history", () => {
  it("tracks dirty state against saved revision and restores selections/cursor", () => {
    const initial = richState();
    const beforeView = view(["aaaaaaaaaaaa"], "aaaaaaaaaaaa");
    const afterView = view(["aaaaaaaaaaaa"], "aaaaaaaaaaaa");
    const env = makeEnv(initial, 9000);
    const edited = editNode(initial, "aaaaaaaaaaaa", { title: "Changed" }, env);
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;

    let history = createHistory(initial);
    expect(isHistoryDirty(history)).toBe(false);
    expect(canUndo(history)).toBe(false);
    expect(canRedo(history)).toBe(false);

    history = commitHistory(history, edited.state, {
      label: "Edit title",
      viewBefore: beforeView,
      viewAfter: afterView,
    });
    expect(history.revision).toBe(1);
    expect(isHistoryDirty(history)).toBe(true);
    expect(history.present.dirty).toBe(true);
    expect(canUndo(history)).toBe(true);
    expect(canRedo(history)).toBe(false);

    history = markHistorySaved(history);
    expect(isHistoryDirty(history)).toBe(false);
    expect(history.present.dirty).toBe(false);

    const undone = undoHistory(history);
    expect(undone.view).toEqual(beforeView);
    expect(undone.history.revision).toBe(0);
    expect(isHistoryDirty(undone.history)).toBe(true);
    expect(undone.history.present.dirty).toBe(true);
    expect(undone.history.present.nodes["aaaaaaaaaaaa"].raw.title).toBe("Zebra");
    expect(undone.history.present.nodes["aaaaaaaaaaaa"].raw.lastModified).toBe(1000);
    expect(canRedo(undone.history)).toBe(true);

    const redone = redoHistory(undone.history);
    expect(redone.view).toEqual(afterView);
    expect(redone.history.revision).toBe(1);
    expect(isHistoryDirty(redone.history)).toBe(false);
    expect(redone.history.present.nodes["aaaaaaaaaaaa"].raw.title).toBe("Changed");
    expect(redone.history.present.nodes["aaaaaaaaaaaa"].raw.lastModified).toBe(9000);
  });

  it("restores exact mixed operations (move, copy, edit, sort) and timestamps", () => {
    const initial = richState();
    const initialSerialized = serializeDocument(initial);
    const initialNodes = initial.nodes;
    const initialNextId = initial.nextId;

    const moved = moveNodes(initial, ["dddddddddddd"], "toolbar_____", 1, makeEnv(initial, 7000));
    expect(moved.ok).toBe(true);
    const copied = copyNodes(moved.state, ["ffffffffffff"], "unfiled_____", 1, makeEnv(moved.state, 8000));
    expect(copied.ok).toBe(true);
    const edited = editNode(copied.state, "aaaaaaaaaaaa", { title: "Edited", tags: ["z", "a"] }, makeEnv(copied.state, 9000));
    expect(edited.ok).toBe(true);
    const sorted = sortFolder(edited.state, "menu________", makeEnv(edited.state, 10000), createTitleComparator("en"));
    expect(sorted.ok).toBe(true);

    let history = createHistory(initial);
    history = commitHistory(history, moved.state, { label: "Move", viewBefore: view([], "dddddddddddd"), viewAfter: view(["dddddddddddd"], "dddddddddddd") });
    history = commitHistory(history, copied.state, { label: "Copy", viewBefore: view(["dddddddddddd"], "dddddddddddd"), viewAfter: view(copied.insertedIds!, copied.insertedIds![0]) });
    history = commitHistory(history, edited.state, { label: "Edit", viewBefore: view(copied.insertedIds!, copied.insertedIds![0]), viewAfter: view(["aaaaaaaaaaaa"], "aaaaaaaaaaaa") });
    history = commitHistory(history, sorted.state, { label: "Sort", viewBefore: view(["aaaaaaaaaaaa"], "aaaaaaaaaaaa"), viewAfter: view(["aaaaaaaaaaaa"], "aaaaaaaaaaaa") });

    const finalState = sorted.state;
    const finalNextId = finalState.nextId;
    expect(finalNextId).toBeGreaterThan(initialNextId);

    let current = history;
    for (let i = 0; i < 4; i += 1) {
      current = undoHistory(current).history;
    }
    expect(serializeDocument(current.present)).toBe(initialSerialized);
    expect(current.present.nodes).toEqual(initialNodes);
    expect(current.revision).toBe(0);
    expect(isHistoryDirty(current)).toBe(false);
    expect(canUndo(current)).toBe(false);
    // nextId is a high-water mark outside history and never rewinds.
    expect(current.present.nextId).toBe(finalNextId);

    let redoing = current;
    for (let i = 0; i < 4; i += 1) {
      redoing = redoHistory(redoing).history;
    }
    expect(serializeDocument(redoing.present)).toBe(serializeDocument(finalState));
    expect(redoing.present.nodes).toEqual(finalState.nodes);
    expect(redoing.present.nextId).toBe(finalNextId);
    expect(redoing.revision).toBe(4);
    expect(canRedo(redoing)).toBe(false);
  });

  it("truncates redo on new action and avoids saved-revision / nextId collisions", () => {
    const initial = richState();
    const initialNextId = initial.nextId;
    let history = createHistory(initial);
    const env = makeEnv(initial, 7000);
    const copied = copyNodes(initial, ["ffffffffffff"], "unfiled_____", 1, env);
    expect(copied.ok).toBe(true);
    if (!copied.ok) return;
    const newNodesCount =
      Object.keys(copied.state.nodes).length - Object.keys(initial.nodes).length;
    expect(newNodesCount).toBeGreaterThan(0);
    expect(copied.state.nextId).toBe(initialNextId + newNodesCount);

    history = commitHistory(history, copied.state, { label: "Copy" });
    history = markHistorySaved(history);
    expect(history.savedRevision).toBe(1);

    const undone = undoHistory(history);
    expect(undone.history.revision).toBe(0);
    expect(isHistoryDirty(undone.history)).toBe(true);
    expect(undone.history.present.nextId).toBe(copied.state.nextId);

    // New action after undo gets a fresh revision that cannot collide with savedRevision 1.
    const edited = editNode(undone.history.present, "aaaaaaaaaaaa", { title: "New branch" }, env);
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    history = commitHistory(undone.history, edited.state, { label: "Edit after undo" });
    expect(history.revision).toBe(2);
    expect(history.savedRevision).toBe(1);
    expect(isHistoryDirty(history)).toBe(true);
    expect(canRedo(history)).toBe(false);
    expect(redoHistory(history).history).toBe(history);

    // New copies continue from the still-advanced high-water mark, never reusing old IDs.
    const beforeAgainNextId = history.present.nextId;
    const copiedAgain = copyNodes(history.present, ["ffffffffffff"], "unfiled_____", 1, makeEnv(history.present, 8000, "r"));
    expect(copiedAgain.ok).toBe(true);
    if (!copiedAgain.ok) return;
    expect(copiedAgain.insertedIds).toHaveLength(1);
    expect(copiedAgain.insertedIds![0]).not.toBe(copied.insertedIds![0]);
    // All newly copied node ids are >= previous high-water.
    for (const node of Object.values(copiedAgain.state.nodes)) {
      if (node.raw.id !== undefined && typeof node.raw.id === "number") {
        // Existing nodes keep their old ids; only newly added nodes must be >= high-water.
        if (!history.present.nodes[node.id]) {
          expect(node.raw.id).toBeGreaterThanOrEqual(beforeAgainNextId);
        }
      }
    }
    const againCount =
      Object.keys(copiedAgain.state.nodes).length - Object.keys(history.present.nodes).length;
    expect(copiedAgain.state.nextId).toBe(beforeAgainNextId + againCount);
  });

  it("ignores identical-state commits and limits history depth", () => {
    const initial = richState();
    let history = createHistory(initial, 2);
    expect(commitHistory(history, history.present)).toBe(history);

    const env = makeEnv(initial, 7000);
    let state = initial;
    for (const title of ["One", "Two", "Three"]) {
      const result = editNode(state, "aaaaaaaaaaaa", { title }, env);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      state = result.state;
      history = commitHistory(history, state);
    }
    expect(history.past).toHaveLength(2);
    expect(history.revision).toBe(3);
    const once = undoHistory(history);
    const twice = undoHistory(once.history);
    expect(twice.history.present.nodes["aaaaaaaaaaaa"].raw.title).toBe("One");
    expect(canUndo(twice.history)).toBe(false);
  });

  it("dirty clears when undoing back to the saved revision", () => {
    const initial = richState();
    let history = createHistory(initial);
    const env = makeEnv(initial, 7000);
    const edit1 = editNode(initial, "aaaaaaaaaaaa", { title: "A" }, env);
    if (!edit1.ok) throw new Error("edit1 failed");
    history = commitHistory(history, edit1.state);
    history = markHistorySaved(history);

    const edit2 = editNode(history.present, "aaaaaaaaaaaa", { title: "B" }, env);
    if (!edit2.ok) throw new Error("edit2 failed");
    history = commitHistory(history, edit2.state);
    expect(isHistoryDirty(history)).toBe(true);
    history = undoHistory(history).history;
    expect(isHistoryDirty(history)).toBe(false);
    expect(history.present.nodes["aaaaaaaaaaaa"].raw.title).toBe("A");
    history = redoHistory(history).history;
    expect(isHistoryDirty(history)).toBe(true);
    expect(history.present.nodes["aaaaaaaaaaaa"].raw.title).toBe("B");
  });
});

describe("delete history restoration", () => {
  it("restores exact subtree raw data, identities, order, and timestamps with saved-revision and nextId invariants", () => {
    const initial = richState();
    const copied = copyNodes(
      initial,
      ["aaaaaaaaaaaa"],
      "toolbar_____",
      1,
      makeEnv(initial, 7000, "c"),
    );
    expect(copied.ok).toBe(true);
    if (!copied.ok) return;

    let history = createHistory(initial);
    history = commitHistory(history, copied.state, { label: "Copy" });
    const beforeDelete = history.present;
    const highWater = beforeDelete.nextId;
    expect(highWater).toBeGreaterThan(initial.nextId);

    const deleted = deleteNodes(
      beforeDelete,
      ["ffffffffffff"],
      makeEnv(beforeDelete, 9000),
    );
    expect(deleted.ok).toBe(true);
    expect(deleted.removedIds).toEqual(["ffffffffffff", "cccccccccccc"]);
    if (!deleted.ok) return;

    const viewBefore: ViewFocus = {
      activePane: "left",
      panes: {
        left: {
          selection: ["ffffffffffff", "cccccccccccc"],
          cursorId: "cccccccccccc",
          restoreExpandedIds: ["ffffffffffff"],
        },
        right: { selection: ["eeeeeeeeeeee"], cursorId: "eeeeeeeeeeee" },
      },
    };
    const viewAfter: ViewFocus = {
      activePane: "left",
      panes: {
        left: { selection: ["aaaaaaaaaaaa"], cursorId: "aaaaaaaaaaaa" },
        right: { selection: ["eeeeeeeeeeee"], cursorId: "eeeeeeeeeeee" },
      },
    };
    history = commitHistory(history, deleted.state, {
      label: "Delete",
      viewBefore,
      viewAfter,
    });
    expect(history.past[history.past.length - 1].label).toBe("Delete");
    const afterDeleteNodes = history.present.nodes;
    const afterDeleteSerialized = serializeDocument(history.present);
    history = markHistorySaved(history);
    expect(isHistoryDirty(history)).toBe(false);

    const undone = undoHistory(history);
    expect(undone.view).toEqual(viewBefore);
    expect(undone.view?.panes.left?.restoreExpandedIds).toEqual(["ffffffffffff"]);
    expect(undone.history.present.nodes).toEqual(beforeDelete.nodes);
    expect(serializeDocument(undone.history.present)).toBe(serializeDocument(beforeDelete));
    expect(undone.history.present.nodes["menu________"].children).toEqual([
      "aaaaaaaaaaaa",
      "ssssssssssss",
      "bbbbbbbbbbbb",
      "ffffffffffff",
      "dddddddddddd",
    ]);
    expect(undone.history.present.nodes["ffffffffffff"].raw).toEqual(
      beforeDelete.nodes["ffffffffffff"].raw,
    );
    expect(undone.history.present.nodes["cccccccccccc"].raw).toEqual(
      beforeDelete.nodes["cccccccccccc"].raw,
    );
    expect(undone.history.present.nodes["cccccccccccc"].raw.guid).toBe("cccccccccccc");
    expect(undone.history.present.nodes["cccccccccccc"].raw.id).toBe(14);
    expect(undone.history.present.nodes["cccccccccccc"].raw.lastModified).toBe(1000);
    expect(undone.history.present.nodes["cccccccccccc"].raw.unknownField).toEqual({
      nested: [1, 2, 3],
    });
    expect(undone.history.present.nextId).toBe(highWater);
    expect(isHistoryDirty(undone.history)).toBe(true);
    expect(undone.history.present.dirty).toBe(true);

    const redone = redoHistory(undone.history);
    expect(redone.view).toEqual(viewAfter);
    expect(redone.view?.panes.left?.restoreExpandedIds).toBeUndefined();
    expect(redone.history.present.nodes).toEqual(afterDeleteNodes);
    expect(serializeDocument(redone.history.present)).toBe(afterDeleteSerialized);
    expect(redone.history.present.nodes["ffffffffffff"]).toBeUndefined();
    expect(redone.history.present.nodes["cccccccccccc"]).toBeUndefined();
    expect(redone.history.present.nextId).toBe(highWater);
    expect(isHistoryDirty(redone.history)).toBe(false);
    expect(redone.history.present.dirty).toBe(false);
  });
});
