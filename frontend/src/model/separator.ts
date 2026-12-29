/** Strict planning for the approved "Add separator below" creation command. */
import type { DocumentState, NodeId } from "./types";
import {
  exceedsMaxDepthAt,
  isExtraRootSubtree,
  isLockedForMutation,
} from "./guards";
import { MAX_DOCUMENT_DEPTH } from "../schema/places/adapter";

export interface SeparatorPlan {
  targetId: NodeId;
  parentId: NodeId;
  insertIndex: number;
}

export type SeparatorPlanResult =
  | { ok: true; plan: SeparatorPlan }
  | { ok: false; error: string };

export function planSeparatorBelow(
  state: DocumentState,
  targetId: NodeId,
): SeparatorPlanResult {
  const target = state.nodes[targetId];
  if (!target) return { ok: false, error: `Node "${targetId}" not found.` };
  if (target.kind === "folder") {
    return {
      ok: false,
      error: "Add separator below is available only on non-folder rows.",
    };
  }
  if (isLockedForMutation(state, targetId)) {
    return { ok: false, error: "This node is read-only." };
  }

  const parentId = target.parentId;
  if (!parentId || parentId === state.rootId) {
    return { ok: false, error: "Cannot add a child to the document root." };
  }
  const parent = state.nodes[parentId];
  if (!parent) return { ok: false, error: `Destination folder "${parentId}" not found.` };
  if (isExtraRootSubtree(state, parentId)) {
    return { ok: false, error: "This root-level node is read-only." };
  }
  if (parent.kind !== "folder") {
    return { ok: false, error: "Destination is not a folder." };
  }

  const targetIndex = parent.children.indexOf(targetId);
  if (targetIndex < 0 || parent.children[targetIndex] !== targetId) {
    return { ok: false, error: "Target is no longer a direct child of its parent." };
  }
  if (exceedsMaxDepthAt(state, parentId, [0])) {
    return {
      ok: false,
      error: `Add separator would exceed the maximum tree depth of ${MAX_DOCUMENT_DEPTH}.`,
    };
  }

  return {
    ok: true,
    plan: { targetId, parentId, insertIndex: targetIndex + 1 },
  };
}

export function canAddSeparatorBelow(state: DocumentState, targetId: NodeId): boolean {
  return planSeparatorBelow(state, targetId).ok;
}
