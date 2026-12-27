/** Pure delete target resolution and atomic planning (delete plan §3). */
import type { DocumentState, NodeId, PaneState } from "./types";
import {
  BUILTIN_FOLDER_ROOTS,
  findPlaceReferenceIds,
  getDisplayName,
} from "../schema/places/adapter";
import { getSubtreeIds, isLockedForMutation } from "./guards";
import { getTreePreorder, payloadSelection } from "./selection";

export const DELETE_CONFIRM_THRESHOLD = 10;

export interface DeleteCounts {
  folders: number;
  bookmarks: number;
  separators: number;
  opaque: number;
}

export interface DeletePlan {
  /** Top-level payload IDs in tree pre-order. */
  topIds: NodeId[];
  /** Every removed node in deduplicated subtree pre-order. */
  removedIds: NodeId[];
  removedCount: number;
  counts: DeleteCounts;
  /** Unique surviving bookmark referrers in document pre-order. */
  placeReferenceIds: NodeId[];
  placeReferenceCount: number;
}

export type DeletePlanResult =
  | (DeletePlan & { ok: true })
  | { ok: false; error: string };

/**
 * Resolves the UI payload. Any non-empty raw selection is authoritative:
 * locked/stale IDs are filtered, but the cursor is never used as a fallback.
 */
export function resolveDeleteTargets(doc: DocumentState, pane: PaneState): NodeId[] {
  if (pane.selection.length > 0) {
    const existingSelection = pane.selection.filter((id) => Boolean(doc.nodes[id]));
    return payloadSelection(doc, existingSelection);
  }
  const cursorId = pane.cursorId;
  if (cursorId !== null && doc.nodes[cursorId] && !isLockedForMutation(doc, cursorId)) {
    return [cursorId];
  }
  return [];
}

/** Validates the complete request before pruning or computing a delete plan. */
export function planDelete(
  doc: DocumentState,
  ids: readonly NodeId[],
): DeletePlanResult {
  if (ids.length === 0) return { ok: false, error: "Nothing to delete." };
  for (const id of ids) {
    if (!doc.nodes[id]) return { ok: false, error: `Node "${id}" not found.` };
    if (isLockedForMutation(doc, id)) {
      return {
        ok: false,
        error: "Built-in and locked root nodes cannot be deleted.",
      };
    }
  }

  const topIds = payloadSelection(doc, ids);
  const removedIds: NodeId[] = [];
  const removedSet = new Set<NodeId>();
  const counts: DeleteCounts = { folders: 0, bookmarks: 0, separators: 0, opaque: 0 };
  for (const topId of topIds) {
    for (const id of getSubtreeIds(doc, topId)) {
      if (removedSet.has(id)) continue;
      removedSet.add(id);
      removedIds.push(id);
      const kind = doc.nodes[id].kind;
      if (kind === "folder") counts.folders += 1;
      else if (kind === "bookmark") counts.bookmarks += 1;
      else if (kind === "separator") counts.separators += 1;
      else counts.opaque += 1;
    }
  }

  const topSet = new Set(topIds);
  for (const builtin of BUILTIN_FOLDER_ROOTS) {
    const rootNode = doc.nodes[builtin.guid];
    if (!rootNode || !rootNode.children.some((childId) => topSet.has(childId))) continue;
    const remaining = rootNode.children.filter((childId) => !topSet.has(childId));
    if (remaining.length === 0) {
      const label = getDisplayName(rootNode) || builtin.label;
      return { ok: false, error: `Cannot empty the built-in root "${label}".` };
    }
  }

  const placeReferenceIds: NodeId[] = [];
  const referrerSet = new Set<NodeId>();
  for (const id of getTreePreorder(doc)) {
    if (removedSet.has(id) || referrerSet.has(id)) continue;
    const node = doc.nodes[id];
    if (node.kind !== "bookmark" || typeof node.raw.uri !== "string") continue;
    if (findPlaceReferenceIds(node.raw.uri, removedSet).length === 0) continue;
    referrerSet.add(id);
    placeReferenceIds.push(id);
  }

  return {
    ok: true,
    topIds,
    removedIds,
    removedCount: removedIds.length,
    counts,
    placeReferenceIds,
    placeReferenceCount: placeReferenceIds.length,
  };
}
