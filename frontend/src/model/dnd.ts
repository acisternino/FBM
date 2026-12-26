/**
 * Pure pointer-drop resolution (plan §8). The view only chooses the target
 * and calls this function; indicator validity and applied mutation come from
 * the same result.
 */
import type { DocumentState, NodeId } from "./types";
import {
  exceedsMaxDepthAt,
  getSubtreeHeight,
  isLockedForMutation,
  isDescendant,
  isExtraRootSubtree,
} from "./guards";
import { pruneSelection } from "./selection";
import {
  BUILTIN_FOLDER_ROOTS,
  getDisplayName,
  isBuiltinFolderGuid,
  MAX_DOCUMENT_DEPTH,
} from "../schema/places/adapter";

export type DropMode = "move" | "copy";
export type DropZone = "before" | "after" | "into";

export interface DropTarget {
  zone: DropZone;
  targetId: NodeId;
}

export interface ResolvedDropOk {
  ok: true;
  parentId: NodeId;
  index: number;
  /**
   * Resulting destination parent's children order. For move this is the exact
   * final order; for copy the payload ids are placeholders for the fresh ids
   * that the copy operation will allocate.
   */
  orderedChildren: NodeId[];
  noOp: boolean;
  payloadIds: NodeId[];
}

export interface ResolvedDropError {
  ok: false;
  error: string;
}

export type ResolveDropResult = ResolvedDropOk | ResolvedDropError;

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** `resolveDrop(mode, payloadIds, target, doc)` — pure drop resolution. */
export function resolveDrop(
  mode: DropMode,
  payloadIds: readonly NodeId[],
  target: DropTarget,
  state: DocumentState,
): ResolveDropResult {
  if (payloadIds.length === 0) return { ok: false, error: "Nothing to drag." };

  for (const id of payloadIds) {
    if (!state.nodes[id]) return { ok: false, error: `Node "${id}" not found.` };
    if (isLockedForMutation(state, id)) {
      return { ok: false, error: "Built-in and locked root nodes cannot be moved or copied." };
    }
  }

  const ids = pruneSelection(state, payloadIds);
  if (ids.length === 0) return { ok: false, error: "Nothing to drag." };
  const payloadSet = new Set(ids);

  const targetNode = state.nodes[target.targetId];
  if (!targetNode) return { ok: false, error: "Drop target not found." };

  for (const id of ids) {
    if (isDescendant(state, target.targetId, id)) {
      return { ok: false, error: "Cannot drop a node into itself or its descendants." };
    }
  }

  let parentId: NodeId;

  if (target.zone === "into") {
    if (targetNode.id === state.rootId) {
      return { ok: false, error: "Document root is not a drop target." };
    }
    if (isExtraRootSubtree(state, targetNode.id)) {
      return { ok: false, error: "This root-level node is read-only." };
    }
    if (targetNode.kind !== "folder") {
      return { ok: false, error: "Only folders accept drops into them." };
    }
    parentId = targetNode.id;
  } else {
    if (targetNode.parentId === null || targetNode.id === state.rootId) {
      return { ok: false, error: "Document root is not a drop target." };
    }
    if (isLockedForMutation(state, targetNode.id) || isBuiltinFolderGuid(targetNode.id)) {
      return { ok: false, error: "Built-in and locked root nodes cannot be reordered." };
    }
    if (targetNode.parentId === state.rootId) {
      return { ok: false, error: "Document root is not a drop target." };
    }
    parentId = targetNode.parentId;
  }

  const parentNode = state.nodes[parentId];
  if (!parentNode) return { ok: false, error: "Destination folder not found." };
  if (parentId === state.rootId) return { ok: false, error: "Cannot add a child to the document root." };
  if (isExtraRootSubtree(state, parentId)) {
    return { ok: false, error: "This root-level node is read-only." };
  }
  if (parentNode.kind !== "folder") {
    return { ok: false, error: "Destination is not a folder." };
  }

  if (exceedsMaxDepthAt(state, parentId, ids.map((id) => getSubtreeHeight(state, id)))) {
    return {
      ok: false,
      error: `Drop would exceed the maximum tree depth of ${MAX_DOCUMENT_DEPTH}.`,
    };
  }

  if (mode === "move") {
    for (const builtin of BUILTIN_FOLDER_ROOTS) {
      const rootNode = state.nodes[builtin.guid];
      if (!rootNode) continue;
      if (!rootNode.children.some((childId) => payloadSet.has(childId))) continue;
      const remaining = rootNode.children.filter((childId) => !payloadSet.has(childId));
      if (remaining.length === 0 && parentId !== builtin.guid) {
        const label = getDisplayName(rootNode) || builtin.label;
        return { ok: false, error: `Cannot empty the built-in root "${label}".` };
      }
    }
  }

  const baseChildren =
    mode === "move"
      ? parentNode.children.filter((childId) => !payloadSet.has(childId))
      : parentNode.children.slice();

  let index: number;
  if (target.zone === "into") {
    index = baseChildren.length;
  } else {
    const targetIndex = baseChildren.indexOf(target.targetId);
    if (targetIndex < 0) {
      return { ok: false, error: "Invalid drop target." };
    }
    index = target.zone === "before" ? targetIndex : targetIndex + 1;
  }

  const orderedChildren = [...baseChildren];
  orderedChildren.splice(index, 0, ...ids);

  let noOp = false;
  if (mode === "move") {
    const sameParent = ids.every((id) => state.nodes[id].parentId === parentId);
    if (sameParent && arraysEqual(parentNode.children, orderedChildren)) {
      noOp = true;
    }
  }

  return {
    ok: true,
    parentId,
    index,
    orderedChildren,
    noOp,
    payloadIds: ids,
  };
}
