import { describe, expect, it } from "vitest";
import type { DocumentState, PaneState } from "./types";
import { loadPlacesBackup } from "../schema/places/adapter";
import { createRichPlacesDoc } from "../schema/places/fixtures/builders";
import {
  getCommandTargets,
  getVisibleRowEntries,
  getVisibleRows,
  payloadSelection,
  pruneSelection,
  reconcileCollapse,
  reconcilePaneState,
  resolvePasteTarget,
  selectAllVisible,
  selectInsertedInPane,
  selectRange,
  toggleSelection,
} from "./selection";

function richState(): DocumentState {
  const loaded = loadPlacesBackup(JSON.stringify(createRichPlacesDoc()));
  if (loaded.status !== "ok") throw new Error("rich fixture should load");
  return loaded.document;
}

function pane(overrides: Partial<PaneState> = {}): PaneState {
  return {
    expanded: new Set(),
    selection: [],
    cursorId: null,
    anchorId: null,
    scrollTop: 0,
    ...overrides,
  };
}

describe("selection helpers", () => {
  const state = richState();

  it("flattens visible rows in pre-order with depths, root not rendered", () => {
    expect(getVisibleRows(state, new Set())).toEqual([
      "menu________",
      "toolbar_____",
      "unfiled_____",
      "mobile______",
    ]);
    const visible = getVisibleRowEntries(state, new Set(["menu________"]));
    expect(visible.map((r) => r.id)).toEqual([
      "menu________",
      "aaaaaaaaaaaa",
      "ssssssssssss",
      "bbbbbbbbbbbb",
      "ffffffffffff",
      "dddddddddddd",
      "toolbar_____",
      "unfiled_____",
      "mobile______",
    ]);
    expect(visible.find((r) => r.id === "aaaaaaaaaaaa")?.depth).toBe(1);
    const deep = getVisibleRowEntries(state, new Set(["menu________", "ffffffffffff"]));
    expect(deep.find((r) => r.id === "cccccccccccc")?.depth).toBe(2);
  });

  it("prunes duplicates, missing ids, descendants and orders by tree pre-order", () => {
    expect(
      pruneSelection(state, ["bbbbbbbbbbbb", "ffffffffffff", "cccccccccccc", "bbbbbbbbbbbb", "missingnode1"]),
    ).toEqual(["bbbbbbbbbbbb", "ffffffffffff"]);
    expect(pruneSelection(state, ["cccccccccccc", "menu________", "aaaaaaaaaaaa"])).toEqual([
      "menu________",
    ]);
    expect(pruneSelection(state, [])).toEqual([]);
  });

  it("payloadSelection excludes built-in/locked roots before pruning descendants", () => {
    expect(payloadSelection(state, ["menu________", "cccccccccccc"])).toEqual([
      "cccccccccccc",
    ]);
    expect(payloadSelection(state, ["root________", "menu________"])).toEqual([]);
    expect(
      payloadSelection(state, ["ffffffffffff", "cccccccccccc", "bbbbbbbbbbbb"]),
    ).toEqual(["bbbbbbbbbbbb", "ffffffffffff"]);
  });

  it("supports visible-row range selection and toggling", () => {
    const visible = getVisibleRows(state, new Set(["menu________"]));
    expect(selectRange(visible, "bbbbbbbbbbbb", "ffffffffffff")).toEqual([
      "bbbbbbbbbbbb",
      "ffffffffffff",
    ]);
    expect(selectRange(visible, "ffffffffffff", "bbbbbbbbbbbb")).toEqual([
      "bbbbbbbbbbbb",
      "ffffffffffff",
    ]);
    expect(selectRange(visible, null, "toolbar_____")).toEqual(["toolbar_____"]);
    expect(selectRange(visible, "missingnode1", "toolbar_____")).toEqual(["toolbar_____"]);
    expect(selectRange(visible, "menu________", "missingnode1")).toEqual([]);

    expect(toggleSelection(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleSelection(["a", "b"], "a")).toEqual(["b"]);
    expect(selectAllVisible(visible)).toEqual(visible);
  });

  it("reconciles collapse: hidden selections removed, cursor/anchor move to collapsed container", () => {
    const before = pane({
      expanded: new Set(["menu________", "ffffffffffff"]),
      selection: ["bbbbbbbbbbbb", "cccccccccccc", "ffffffffffff"],
      cursorId: "cccccccccccc",
      anchorId: "cccccccccccc",
      scrollTop: 42,
    });
    const after = reconcileCollapse(
      state,
      before,
      "ffffffffffff",
      new Set(["menu________"]),
    );
    expect(after.selection).toEqual(["bbbbbbbbbbbb", "ffffffffffff"]);
    expect(after.cursorId).toBe("ffffffffffff");
    expect(after.anchorId).toBe("ffffffffffff");
    expect(after.scrollTop).toBe(42);
    expect(after.expanded.has("menu________")).toBe(true);
    expect(after.expanded.has("ffffffffffff")).toBe(false);
  });

  it("reconciles pane state after tree changes", () => {
    const before = pane({
      expanded: new Set(["menu________"]),
      selection: ["missingnode1", "aaaaaaaaaaaa", "cccccccccccc"],
      cursorId: "missingnode1",
      anchorId: "missingnode1",
    });
    const after = reconcilePaneState(state, before, new Set(["menu________"]));
    expect(after.selection).toEqual(["aaaaaaaaaaaa"]);
    expect(after.cursorId).toBe("aaaaaaaaaaaa");
    expect(after.anchorId).toBe("aaaaaaaaaaaa");
    expect(after.expanded.has("menu________")).toBe(true);
    expect(after.expanded.has("missingnode1")).toBe(false);
  });

  it("resolves cursor-based paste target to folder or parent folder, never document root", () => {
    expect(resolvePasteTarget(state, null)).toBeNull();
    expect(resolvePasteTarget(state, "missingnode1")).toBeNull();
    expect(resolvePasteTarget(state, "menu________")).toBe("menu________");
    expect(resolvePasteTarget(state, "ffffffffffff")).toBe("ffffffffffff");
    expect(resolvePasteTarget(state, "aaaaaaaaaaaa")).toBe("menu________");
    expect(resolvePasteTarget(state, "root________")).toBeNull();
  });

  it("keeps cursor vs selection command targets distinct", () => {
    const multi = getCommandTargets(
      state,
      pane({
        selection: ["aaaaaaaaaaaa", "bbbbbbbbbbbb"],
        cursorId: "ffffffffffff",
      }),
    );
    expect(multi.inspector).toBe("multi");
    expect(multi.selectedCount).toBe(2);
    expect(multi.editNodeId).toBeNull();
    expect(multi.payloadIds).toEqual(["aaaaaaaaaaaa", "bbbbbbbbbbbb"]);
    expect(multi.contextTargetId).toBe("ffffffffffff");
    expect(multi.pasteParentId).toBe("ffffffffffff");

    const single = getCommandTargets(
      state,
      pane({
        selection: ["ffffffffffff"],
        cursorId: "aaaaaaaaaaaa",
      }),
    );
    expect(single.inspector).toBe("single");
    expect(single.editNodeId).toBe("ffffffffffff");
    expect(single.contextTargetId).toBe("aaaaaaaaaaaa");
    expect(single.pasteParentId).toBe("menu________");

    const builtinPlusChild = getCommandTargets(
      state,
      pane({
        selection: ["menu________", "cccccccccccc"],
        cursorId: null,
      }),
    );
    expect(builtinPlusChild.selectedCount).toBe(2);
    expect(builtinPlusChild.inspector).toBe("multi");
    expect(builtinPlusChild.editNodeId).toBeNull();
    expect(builtinPlusChild.payloadIds).toEqual(["cccccccccccc"]);
    expect(builtinPlusChild.pasteParentId).toBeNull();

    const empty = getCommandTargets(
      state,
      pane({ selection: [], cursorId: "aaaaaaaaaaaa" }),
    );
    expect(empty.inspector).toBe("empty");
    expect(empty.editNodeId).toBeNull();
    expect(empty.pasteParentId).toBe("menu________");
  });

  it("auto-expands destination parent and selects inserted nodes", () => {
    const before = pane({ expanded: new Set(), scrollTop: 12 });
    const after = selectInsertedInPane(state, before, "menu________", [
      "aaaaaaaaaaaa",
      "bbbbbbbbbbbb",
    ]);
    expect(after.expanded.has("menu________")).toBe(true);
    expect(after.selection).toEqual(["aaaaaaaaaaaa", "bbbbbbbbbbbb"]);
    expect(after.cursorId).toBe("aaaaaaaaaaaa");
    expect(after.anchorId).toBe("aaaaaaaaaaaa");
    expect(after.scrollTop).toBe(12);
  });
});
