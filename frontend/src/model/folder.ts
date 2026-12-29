/** Strict planning for the approved "New folder inside" creation command. */
import type { DocumentState, NodeId } from "./types";
import { exceedsMaxDepthAt, validateDestination } from "./guards";
import { MAX_DOCUMENT_DEPTH } from "../schema/places/adapter";

export interface FolderInsidePlan {
  targetId: NodeId;
  parentId: NodeId;
  insertIndex: number;
}

export type FolderInsidePlanResult =
  | { ok: true; plan: FolderInsidePlan }
  | { ok: false; error: string };

export function planFolderInside(
  state: DocumentState,
  targetId: NodeId,
): FolderInsidePlanResult {
  if (targetId === state.rootId) {
    return { ok: false, error: "Cannot add a child to the document root." };
  }
  const target = state.nodes[targetId];
  if (!target) return { ok: false, error: `Node "${targetId}" not found.` };
  if (target.kind !== "folder") {
    return {
      ok: false,
      error: "New folder inside is available only on folder rows.",
    };
  }
  const destination = validateDestination(state, targetId);
  if ("error" in destination) return { ok: false, error: destination.error };

  if (target.parentId !== null) {
    const parent = state.nodes[target.parentId];
    if (!parent || !parent.children.includes(targetId)) {
      return {
        ok: false,
        error: "Target folder is no longer attached to its parent.",
      };
    }
  }

  if (exceedsMaxDepthAt(state, targetId, [0])) {
    return {
      ok: false,
      error: `Add folder would exceed the maximum tree depth of ${MAX_DOCUMENT_DEPTH}.`,
    };
  }

  return {
    ok: true,
    plan: {
      targetId,
      parentId: targetId,
      insertIndex: target.children.length,
    },
  };
}

export function canAddFolderInside(state: DocumentState, targetId: NodeId): boolean {
  return planFolderInside(state, targetId).ok;
}
