/**
 * Structural guards shared by operations, selection and clipboard helpers.
 */
import type { DocumentState, NodeId } from "./types";
import { isBuiltinFolderGuid } from "../schema/places/kinds";

export function isDocumentRoot(state: DocumentState, id: NodeId): boolean {
  return id === state.rootId;
}

export function isBuiltInRootFolder(state: DocumentState, id: NodeId): boolean {
  return Boolean(state.nodes[id]) && isBuiltinFolderGuid(id);
}

/** True for the document root, built-in folder roots themselves, and any
 * node inside an extra/legacy root-level subtree. */
export function isExtraRootSubtree(state: DocumentState, id: NodeId): boolean {
  let current: NodeId | null = id;
  const seen = new Set<NodeId>();
  while (current !== null) {
    if (seen.has(current)) return true;
    seen.add(current);
    const node = state.nodes[current];
    if (!node) return false;
    if (node.parentId === state.rootId) {
      return !isBuiltinFolderGuid(current);
    }
    if (node.parentId === null) {
      return current === state.rootId;
    }
    current = node.parentId;
  }
  return false;
}

export function isLockedForMutation(state: DocumentState, id: NodeId): boolean {
  if (id === state.rootId) return true;
  if (!state.nodes[id]) return true;
  if (isBuiltinFolderGuid(id)) return true;
  return isExtraRootSubtree(state, id);
}

export function isInExtraRootSubtree(state: DocumentState, id: NodeId): boolean {
  return isExtraRootSubtree(state, id);
}

export function isDescendant(state: DocumentState, candidateId: NodeId, ancestorId: NodeId): boolean {
  let current: NodeId | null = candidateId;
  const seen = new Set<NodeId>();
  while (current !== null) {
    if (current === ancestorId) return true;
    if (seen.has(current)) return false;
    seen.add(current);
    current = state.nodes[current]?.parentId ?? null;
  }
  return false;
}

export function isStrictDescendant(
  state: DocumentState,
  candidateId: NodeId,
  ancestorId: NodeId,
): boolean {
  if (candidateId === ancestorId) return false;
  return isDescendant(state, candidateId, ancestorId);
}

export function getSubtreeIds(state: DocumentState, rootId: NodeId): NodeId[] {
  const result: NodeId[] = [];
  const visit = (id: NodeId) => {
    const node = state.nodes[id];
    if (!node) return;
    result.push(id);
    for (const child of node.children) visit(child);
  };
  visit(rootId);
  return result;
}

export function getDescendantIds(state: DocumentState, rootId: NodeId): NodeId[] {
  return getSubtreeIds(state, rootId).slice(1);
}
