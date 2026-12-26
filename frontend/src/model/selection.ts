/**
 * Selection, cursor, range and reconciliation helpers (plan §6).
 * Operations inspect `selection` (raw selected rows) separately from
 * `payloadIds` (pruned topmost, built-in/locked roots excluded).
 */
import type { DocumentState, NodeId, PaneState } from "./types";
import { isDescendant, isLockedForMutation, isExtraRootSubtree } from "./guards";

export interface VisibleRow {
  id: NodeId;
  depth: number;
}

/** Pre-order visible rows in a tree pane rooted at the document root. */
export function getVisibleRowEntries(
  state: DocumentState,
  expanded: ReadonlySet<NodeId>,
): VisibleRow[] {
  const rows: VisibleRow[] = [];
  const root = state.nodes[state.rootId];
  if (!root) return rows;
  const visit = (id: NodeId, depth: number) => {
    const node = state.nodes[id];
    if (!node) return;
    rows.push({ id, depth });
    if (node.children.length > 0 && expanded.has(id)) {
      for (const childId of node.children) visit(childId, depth + 1);
    }
  };
  for (const childId of root.children) visit(childId, 0);
  return rows;
}

export function getVisibleRows(
  state: DocumentState,
  expanded: ReadonlySet<NodeId>,
): NodeId[] {
  return getVisibleRowEntries(state, expanded).map((row) => row.id);
}

/** All non-root nodes in tree pre-order (regardless of expansion). */
export function getTreePreorder(state: DocumentState): NodeId[] {
  const result: NodeId[] = [];
  const visit = (id: NodeId) => {
    const node = state.nodes[id];
    if (!node) return;
    result.push(id);
    for (const childId of node.children) visit(childId);
  };
  const root = state.nodes[state.rootId];
  if (root) for (const childId of root.children) visit(childId);
  return result;
}

function sortByTreeOrder(state: DocumentState, ids: readonly NodeId[]): NodeId[] {
  const order = new Map<NodeId, number>();
  getTreePreorder(state).forEach((id, index) => order.set(id, index));
  return [...ids].sort((a, b) => {
    const ai = order.get(a);
    const bi = order.get(b);
    if (ai === undefined && bi === undefined) return 0;
    if (ai === undefined) return 1;
    if (bi === undefined) return -1;
    return ai - bi;
  });
}

/**
 * Removes missing and duplicate ids, orders the selection in tree pre-order,
 * and removes any selected node whose ancestor is also selected (topmost).
 */
export function pruneSelection(state: DocumentState, ids: readonly NodeId[]): NodeId[] {
  const unique = Array.from(new Set(ids.filter((id) => Boolean(state.nodes[id]))));
  const ordered = sortByTreeOrder(state, unique);
  const selected = new Set(ordered);
  return ordered.filter((id) => {
    let current = state.nodes[id]?.parentId ?? null;
    while (current !== null) {
      if (selected.has(current)) return false;
      current = state.nodes[current]?.parentId ?? null;
    }
    return true;
  });
}

/**
 * Operation payload selection: excludes built-in roots, document root and
 * extra/legacy root-level read-only subtrees first, then prunes descendants
 * of selected topmost nodes (so a selected built-in root never hides a
 * selected normal descendant).
 */
export function payloadSelection(state: DocumentState, ids: readonly NodeId[]): NodeId[] {
  const operable = ids.filter(
    (id) => Boolean(state.nodes[id]) && !isLockedForMutation(state, id),
  );
  return pruneSelection(state, operable);
}

export function selectRange(
  visibleRows: readonly NodeId[],
  anchorId: NodeId | null,
  targetId: NodeId,
): NodeId[] {
  const targetIndex = visibleRows.indexOf(targetId);
  if (targetIndex < 0) return [];
  if (!anchorId) return [targetId];
  const anchorIndex = visibleRows.indexOf(anchorId);
  if (anchorIndex < 0) return [targetId];
  const start = Math.min(anchorIndex, targetIndex);
  const end = Math.max(anchorIndex, targetIndex);
  return visibleRows.slice(start, end + 1);
}

export function toggleSelection(selection: readonly NodeId[], id: NodeId): NodeId[] {
  return selection.includes(id) ? selection.filter((value) => value !== id) : [...selection, id];
}

export function selectAllVisible(visibleRows: readonly NodeId[]): NodeId[] {
  return [...visibleRows];
}

/**
 * Collapse reconciliation: hidden descendants leave selection; cursor/anchor
 * hidden by the collapse move to the collapsed container; selection is
 * reordered to the remaining visible rows. Other panes are untouched.
 */
export function reconcileCollapse(
  state: DocumentState,
  pane: PaneState,
  collapsedId: NodeId,
  expandedAfter: ReadonlySet<NodeId>,
): PaneState {
  const expanded = new Set<NodeId>();
  for (const id of expandedAfter) {
    const node = state.nodes[id];
    if (node && node.children.length > 0) expanded.add(id);
  }
  const visible = getVisibleRows(state, expanded);
  const visibleSet = new Set(visible);
  const selectedSet = new Set(pane.selection);
  const selection = visible.filter((id) => selectedSet.has(id));
  let cursorId = pane.cursorId;
  if (cursorId !== null && !visibleSet.has(cursorId)) cursorId = collapsedId;
  let anchorId = pane.anchorId;
  if (anchorId !== null && !visibleSet.has(anchorId)) anchorId = collapsedId;
  return {
    ...pane,
    expanded,
    selection,
    cursorId,
    anchorId,
  };
}

/** Drops missing/hidden IDs, prunes hidden selections and clamps cursor/anchor. */
export function reconcilePaneState(
  state: DocumentState,
  pane: PaneState,
  expandedInput: ReadonlySet<NodeId>,
): PaneState {
  const expanded = new Set<NodeId>();
  for (const id of expandedInput) {
    const node = state.nodes[id];
    if (node && node.children.length > 0) expanded.add(id);
  }
  const visible = getVisibleRows(state, expanded);
  const visibleSet = new Set(visible);
  const selectedSet = new Set(pane.selection.filter((id) => visibleSet.has(id)));
  const selection = visible.filter((id) => selectedSet.has(id));
  let cursorId = pane.cursorId !== null && visibleSet.has(pane.cursorId) ? pane.cursorId : null;
  if (cursorId === null) cursorId = selection[0] ?? visible[0] ?? null;
  let anchorId = pane.anchorId !== null && visibleSet.has(pane.anchorId) ? pane.anchorId : null;
  if (anchorId === null) anchorId = cursorId;
  return { ...pane, expanded, selection, cursorId, anchorId };
}

/** Auto-expands the destination parent and selects inserted/moved nodes there. */
export function selectInsertedInPane(
  state: DocumentState,
  pane: PaneState,
  parentId: NodeId,
  insertedIds: readonly NodeId[],
): PaneState {
  const expanded = new Set(pane.expanded);
  const parent = state.nodes[parentId];
  if (parent && parent.kind === "folder" && parent.children.length > 0) {
    expanded.add(parentId);
  }
  const existing = insertedIds.filter((id) => Boolean(state.nodes[id]));
  const first = existing[0] ?? null;
  return {
    ...pane,
    expanded,
    selection: existing,
    cursorId: first,
    anchorId: first,
  };
}

/**
 * Cursor-based paste target: focused row if it is a folder, otherwise the
 * focused row's parent folder. Null when there is no cursor or target would
 * be the document root / a read-only extra root-level subtree.
 */
export function resolvePasteTarget(
  state: DocumentState,
  cursorId: NodeId | null,
): NodeId | null {
  if (!cursorId) return null;
  const node = state.nodes[cursorId];
  if (!node) return null;
  const targetId = node.kind === "folder" ? cursorId : node.parentId;
  if (!targetId || targetId === state.rootId) return null;
  const target = state.nodes[targetId];
  if (!target || target.kind !== "folder") return null;
  if (isExtraRootSubtree(state, targetId)) return null;
  return targetId;
}

export interface CommandTargets {
  /** Raw selected rows (set semantics), used by inspector and "N selected". */
  selection: NodeId[];
  selectedCount: number;
  /** Selection-based command payload (drag/cut/copy/move/reorder). */
  payloadIds: NodeId[];
  /** Cursor-based context-menu target. */
  contextTargetId: NodeId | null;
  /** Cursor-based paste destination (folder); null if unavailable. */
  pasteParentId: NodeId | null;
  /** Single selected node for F2/edit; null unless exactly one row selected. */
  editNodeId: NodeId | null;
  /** Inspector mode derived from the actual selection row count. */
  inspector: "empty" | "single" | "multi";
}

export function getCommandTargets(state: DocumentState, pane: PaneState): CommandTargets {
  const selection = Array.from(
    new Set(pane.selection.filter((id) => Boolean(state.nodes[id]))),
  );
  const selectedCount = selection.length;
  const singleSelected = selectedCount === 1 ? selection[0] : null;
  const cursorId =
    pane.cursorId !== null && state.nodes[pane.cursorId] ? pane.cursorId : null;
  return {
    selection,
    selectedCount,
    payloadIds: payloadSelection(state, pane.selection),
    contextTargetId: cursorId,
    pasteParentId: resolvePasteTarget(state, cursorId),
    editNodeId: singleSelected,
    inspector: selectedCount === 0 ? "empty" : selectedCount === 1 ? "single" : "multi",
  };
}

export function isDescendantOfSelected(
  state: DocumentState,
  id: NodeId,
  ids: readonly NodeId[],
): boolean {
  return ids.some((candidate) => candidate !== id && isDescendant(state, id, candidate));
}
