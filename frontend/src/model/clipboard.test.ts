import { describe, expect, it } from "vitest";
import type { DocumentState, OperationEnv } from "./types";
import { loadPlacesBackup } from "../schema/places/adapter";
import { createOperationEnv } from "../schema/places/identity";
import { createRichPlacesDoc } from "../schema/places/fixtures/builders";
import { editNode, moveNodes } from "./operations";
import {
  copySelection,
  createClipboard,
  cutSelection,
  getCutNodeIds,
  isCutClipboardValid,
  pasteClipboard,
} from "./clipboard";

function richState(): DocumentState {
  const loaded = loadPlacesBackup(JSON.stringify(createRichPlacesDoc()));
  if (loaded.status !== "ok") throw new Error("rich fixture should load");
  return loaded.document;
}

function makeEnv(state: DocumentState, now = 7000): OperationEnv {
  let counter = 0;
  return createOperationEnv({
    now: () => now,
    nextId: state.nextId,
    guidGenerator: () => `c${String((counter += 1)).padStart(11, "0")}`,
  });
}

describe("clipboard", () => {
  it("copies an immutable snapshot and pastes fresh copies repeatedly without clearing clipboard", () => {
    let state = richState();
    const env = makeEnv(state);
    let clipboard = copySelection(state, ["aaaaaaaaaaaa", "bbbbbbbbbbbb"]);
    expect(clipboard.mode).toBe("copy");
    if (clipboard.mode !== "copy") return;
    expect(clipboard.sourceIds).toEqual(["aaaaaaaaaaaa", "bbbbbbbbbbbb"]);

    // Edit source after copy: snapshot must keep the old title.
    const edited = editNode(state, "aaaaaaaaaaaa", { title: "Zebra edited" }, env);
    expect(edited.ok).toBe(true);
    state = edited.state;

    const first = pasteClipboard(state, clipboard, { cursorId: "menu________" }, env);
    expect(first.ok).toBe(true);
    expect(first.changed).toBe(true);
    expect(first.clipboard).toBe(clipboard); // copy clipboard stays valid
    if (!first.ok) return;
    state = first.state;
    const menu = state.nodes["menu________"];
    const inserted1 = first.insertedIds!;
    expect(inserted1).toHaveLength(2);
    expect(menu.children.slice(-2)).toEqual(inserted1);
    expect(state.nodes[inserted1[0]].raw.title).toBe("Zebra"); // snapshot title, not edited
    expect(state.nodes[inserted1[0]].raw.dateAdded).toBe(7000);
    expect(state.nodes[inserted1[1]].raw.title).toBe("File 10");

    const second = pasteClipboard(state, clipboard, { cursorId: "menu________" }, env);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.insertedIds).toHaveLength(2);
    expect(second.insertedIds![0]).not.toBe(inserted1[0]);
    expect(second.state.nextId).toBeGreaterThan(state.nextId);
    expect(second.state.nodes["menu________"].children.slice(-4)).toEqual([
      ...inserted1,
      ...second.insertedIds!,
    ]);
  });

  it("pastes copy at a leaf cursor's parent folder and rejects missing cursor", () => {
    const state = richState();
    const env = makeEnv(state);
    const clipboard = copySelection(state, ["aaaaaaaaaaaa"]);
    const atLeaf = pasteClipboard(state, clipboard, { cursorId: "eeeeeeeeeeee" }, env);
    expect(atLeaf.ok).toBe(true);
    if (!atLeaf.ok) return;
    expect(atLeaf.state.nodes["toolbar_____"].children.slice(-1)).toEqual(atLeaf.insertedIds);
    expect(atLeaf.destinationParentId).toBe("toolbar_____");

    const noCursor = pasteClipboard(state, clipboard, { cursorId: null }, env);
    expect(noCursor.ok).toBe(false);
    expect(noCursor.clipboard).toBe(clipboard);
  });

  it("cut stores live ids and clears after a successful move paste", () => {
    let state = richState();
    const env = makeEnv(state, 8000);
    let clipboard = cutSelection(state, ["dddddddddddd"]);
    expect(clipboard.mode).toBe("cut");
    expect(getCutNodeIds(clipboard)).toEqual(["dddddddddddd"]);
    expect(isCutClipboardValid(state, clipboard)).toBe(true);

    const pasted = pasteClipboard(state, clipboard, { cursorId: "toolbar_____" }, env);
    expect(pasted.ok).toBe(true);
    expect(pasted.changed).toBe(true);
    expect(pasted.clipboard.mode).toBeNull();
    state = pasted.state;
    expect(state.nodes["dddddddddddd"].parentId).toBe("toolbar_____");
    expect(state.nodes["toolbar_____"].children).toEqual(["eeeeeeeeeeee", "dddddddddddd"]);
    expect(state.nodes["dddddddddddd"].raw.lastModified).toBe(8000);
  });

  it("cut paste respects D14 and keeps the cut clipboard when a target is invalid", () => {
    const state = richState();
    const env = makeEnv(state);
    const clipboard = cutSelection(state, ["111111111111"]); // last child of unfiled built-in
    const result = pasteClipboard(state, clipboard, { cursorId: "toolbar_____" }, env);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Other Bookmarks/);
    expect(result.clipboard).toBe(clipboard);
    expect(state.nodes["111111111111"].parentId).toBe("unfiled_____");
  });

  it("invalidates and clears a stale cut clipboard when a cut node changes parent or disappears", () => {
    let state = richState();
    const env = makeEnv(state);
    const clipboard = cutSelection(state, ["dddddddddddd"]);
    expect(clipboard.mode).toBe("cut");

    const moved = moveNodes(state, ["dddddddddddd"], "toolbar_____", 1, env);
    expect(moved.ok).toBe(true);
    state = moved.state;
    expect(isCutClipboardValid(state, clipboard)).toBe(false);

    const stalePaste = pasteClipboard(state, clipboard, { cursorId: "menu________" }, env);
    expect(stalePaste.ok).toBe(false);
    expect(stalePaste.error).toMatch(/stale/i);
    expect(stalePaste.clipboard.mode).toBeNull();

    const clipboard2 = cutSelection(state, ["aaaaaaaaaaaa"]);
    const nodesWithout = { ...state.nodes };
    delete nodesWithout["aaaaaaaaaaaa"];
    const stateWithout = { ...state, nodes: nodesWithout };
    expect(isCutClipboardValid(stateWithout, clipboard2)).toBe(false);
    const missingPaste = pasteClipboard(stateWithout, clipboard2, { cursorId: "menu________" }, env);
    expect(missingPaste.ok).toBe(false);
    expect(missingPaste.clipboard.mode).toBeNull();
  });

  it("returns an empty clipboard for empty or built-in-only selections", () => {
    const state = richState();
    expect(copySelection(state, []).mode).toBeNull();
    expect(cutSelection(state, []).mode).toBeNull();
    expect(copySelection(state, ["menu________", "root________"]).mode).toBeNull();
    expect(cutSelection(state, ["menu________"]).mode).toBeNull();
    expect(createClipboard().mode).toBeNull();
  });

  it("cuts and pastes multiple nodes preserving relative order", () => {
    let state = richState();
    const env = makeEnv(state, 8100);
    const clipboard = cutSelection(state, ["aaaaaaaaaaaa", "dddddddddddd"]);
    expect(clipboard.mode).toBe("cut");
    expect(getCutNodeIds(clipboard)).toEqual(["aaaaaaaaaaaa", "dddddddddddd"]);
    const result = pasteClipboard(state, clipboard, { cursorId: "toolbar_____" }, env);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.clipboard.mode).toBeNull();
    state = result.state;
    expect(state.nodes["toolbar_____"].children).toEqual([
      "eeeeeeeeeeee",
      "aaaaaaaaaaaa",
      "dddddddddddd",
    ]);
    expect(state.nodes["aaaaaaaaaaaa"].parentId).toBe("toolbar_____");
    expect(state.nodes["dddddddddddd"].parentId).toBe("toolbar_____");
    // Other menu children preserved.
    expect(state.nodes["menu________"].children).not.toContain("aaaaaaaaaaaa");
    expect(state.nodes["menu________"].children).not.toContain("dddddddddddd");
  });

  it("pasting an empty clipboard fails without changing state", () => {
    const state = richState();
    const result = pasteClipboard(state, createClipboard(), { cursorId: "menu________" }, makeEnv(state));
    expect(result.ok).toBe(false);
    expect(result.state).toBe(state);
    expect(result.clipboard.mode).toBeNull();
  });

  it("copy paste into the copied folder itself is rejected by operation guards", () => {
    const state = richState();
    const clipboard = copySelection(state, ["ffffffffffff"]);
    const result = pasteClipboard(
      state,
      clipboard,
      { cursorId: "ffffffffffff" },
      makeEnv(state),
    );
    expect(result.ok).toBe(false);
    expect(result.clipboard).toBe(clipboard);
  });
});
