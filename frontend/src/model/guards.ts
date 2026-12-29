/**
 * Structural guards shared by operations, selection and clipboard helpers.
 */
import type { DocumentState, DocNode, NodeId } from "./types";
import { isBuiltinFolderGuid, MAX_DOCUMENT_DEPTH } from "../schema/places/adapter";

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

/**
 * Destination-folder editability checks shared by move/copy/paste and
 * folder creation. Built-in root contents are editable; the document root,
 * extra/legacy root subtrees, missing nodes and non-folder destinations are
 * rejected. Do not replace this with isLockedForMutation(parentId), which
 * intentionally locks the built-in root folders themselves.
 */
export function validateDestination(
  state: DocumentState,
  parentId: NodeId,
): { parent: DocNode } | { error: string } {
  if (parentId === state.rootId) {
    return { error: "Cannot add a child to the document root." };
  }
  const parent = state.nodes[parentId];
  if (!parent) return { error: `Destination folder "${parentId}" not found.` };
  if (isExtraRootSubtree(state, parentId)) {
    return { error: "This root-level node is read-only." };
  }
  if (parent.kind !== "folder") {
    return { error: "Destination is not a folder." };
  }
  return { parent };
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
  const stack: NodeId[] = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const node = state.nodes[id];
    if (!node) continue;
    result.push(id);
    for (let i = node.children.length - 1; i >= 0; i -= 1) {
      stack.push(node.children[i]);
    }
  }
  return result;
}

export function getDescendantIds(state: DocumentState, rootId: NodeId): NodeId[] {
  return getSubtreeIds(state, rootId).slice(1);
}

/** Depth of a node (document root = 0). */
export function getNodeDepth(state: DocumentState, id: NodeId): number {
  let depth = 0;
  let current = state.nodes[id];
  const seen = new Set<NodeId>();
  while (current && current.parentId !== null) {
    if (seen.has(current.id)) return MAX_DOCUMENT_DEPTH + 1;
    seen.add(current.id);
    depth += 1;
    current = state.nodes[current.parentId];
  }
  return depth;
}

/** Height in edges below a node (leaf = 0). */
export function getSubtreeHeight(state: DocumentState, id: NodeId): number {
  const node = state.nodes[id];
  if (!node) return 0;
  let maxHeight = 0;
  const stack: Array<{ id: NodeId; height: number }> = [{ id, height: 0 }];
  const visited = new Set<NodeId>();
  while (stack.length > 0) {
    const item = stack.pop()!;
    if (visited.has(item.id)) continue;
    visited.add(item.id);
    if (item.height > maxHeight) maxHeight = item.height;
    const current = state.nodes[item.id];
    if (!current) continue;
    for (const childId of current.children) {
      stack.push({ id: childId, height: item.height + 1 });
    }
  }
  return maxHeight;
}

/** True when dropping/inserting subtrees of these heights under parentId would exceed the guard. */
export function exceedsMaxDepthAt(
  state: DocumentState,
  parentId: NodeId,
  subtreeHeights: readonly number[],
): boolean {
  const parentDepth = parentId === state.rootId ? 0 : getNodeDepth(state, parentId);
  return subtreeHeights.some((height) => parentDepth + 1 + height > MAX_DOCUMENT_DEPTH);
}
