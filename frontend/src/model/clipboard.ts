/**
 * Internal clipboard helpers (plan §7):
 * - Cut stores live ids + their parents and dims those ids; it is stale if a
 *   payload node disappears or changes parent, and clears after paste.
 * - Copy stores an immutable deep snapshot at copy time and stays valid across
 *   edits/undo until replaced, document close or repair transition.
 */
import type { DocumentState, NodeId, OperationEnv, OperationResult } from "./types";
import { payloadSelection, resolvePasteTarget } from "./selection";
import {
  insertCopiedTrees,
  moveNodes,
  snapshotSubtrees,
  type CopiedTreeNode,
} from "./operations";

export interface EmptyClipboard {
  mode: null;
}

export interface CutClipboard {
  mode: "cut";
  entries: Array<{ id: NodeId; parentId: NodeId | null }>;
}

export interface CopyClipboard {
  mode: "copy";
  trees: CopiedTreeNode[];
  sourceIds: NodeId[];
}

export type ClipboardState = EmptyClipboard | CutClipboard | CopyClipboard;

export interface ClipboardPasteResult extends OperationResult {
  clipboard: ClipboardState;
}

export function createClipboard(): EmptyClipboard {
  return { mode: null };
}

export function cutSelection(state: DocumentState, rawIds: readonly NodeId[]): ClipboardState {
  const ids = payloadSelection(state, rawIds);
  if (ids.length === 0) return createClipboard();
  return {
    mode: "cut",
    entries: ids.map((id) => ({ id, parentId: state.nodes[id].parentId })),
  };
}

export function copySelection(state: DocumentState, rawIds: readonly NodeId[]): ClipboardState {
  const ids = payloadSelection(state, rawIds);
  if (ids.length === 0) return createClipboard();
  return {
    mode: "copy",
    trees: snapshotSubtrees(state, ids),
    sourceIds: ids,
  };
}

export function isCutClipboardValid(state: DocumentState, clipboard: ClipboardState): boolean {
  if (clipboard.mode !== "cut") return true;
  return clipboard.entries.every((entry) => {
    const node = state.nodes[entry.id];
    return Boolean(node) && node.parentId === entry.parentId;
  });
}

export function getCutNodeIds(clipboard: ClipboardState): NodeId[] {
  return clipboard.mode === "cut" ? clipboard.entries.map((entry) => entry.id) : [];
}

export interface PasteTargetOptions {
  cursorId?: NodeId | null;
  parentId?: NodeId;
}

/**
 * Paste according to the cursor-based target (plan §6/§7): focused row if it
 * is a folder, otherwise its parent; append at end for MVP. Cut paste clears
 * the clipboard on success (or when stale); copy paste keeps its snapshot.
 */
export function pasteClipboard(
  state: DocumentState,
  clipboard: ClipboardState,
  target: PasteTargetOptions,
  env: OperationEnv,
): ClipboardPasteResult {
  if (clipboard.mode === null) {
    return { state, ok: false, changed: false, error: "Clipboard is empty.", clipboard };
  }

  const parentId =
    target.parentId ?? resolvePasteTarget(state, target.cursorId ?? null) ?? undefined;
  if (!parentId) {
    return {
      state,
      ok: false,
      changed: false,
      error: "No valid paste target at the cursor.",
      clipboard,
    };
  }

  if (clipboard.mode === "cut") {
    if (!isCutClipboardValid(state, clipboard)) {
      return {
        state,
        ok: false,
        changed: false,
        error: "Clipboard is stale: a cut item was moved or no longer exists.",
        clipboard: createClipboard(),
      };
    }
    const ids = clipboard.entries.map((entry) => entry.id);
    const dest = state.nodes[parentId];
    const insertIndex = dest ? dest.children.length : 0;
    const result = moveNodes(state, ids, parentId, insertIndex, env);
    return {
      ...result,
      clipboard: result.ok ? createClipboard() : clipboard,
    };
  }

  const dest = state.nodes[parentId];
  const insertIndex = dest ? dest.children.length : 0;
  const result = insertCopiedTrees(state, clipboard.trees, parentId, insertIndex, env);
  return { ...result, clipboard };
}
