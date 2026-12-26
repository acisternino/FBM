/**
 * Standalone model for the Milestone 1 pointer DnD risk spike. It is kept
 * separate from the production `model/` layer (which arrives in later
 * milestones) and exists only to exercise real-WebView pointer behavior.
 */
export type SpikeKind = "folder" | "bookmark" | "separator";
export type PaneId = "left" | "right";
export type DropZone = "before" | "after" | "into";
export type DragMode = "move" | "copy";

export interface SpikeNode {
  id: string;
  title: string;
  kind: SpikeKind;
  locked: boolean;
  parentId: string | null;
  children: string[];
}

export type SpikeDoc = Record<string, SpikeNode>;

export interface SpikeDrop {
  targetPane: PaneId;
  targetId: string;
  zone: DropZone;
  parentId: string;
  index: number;
  mode: DragMode;
  payloadIds: string[];
  valid: boolean;
  noOp?: boolean;
  reason?: string;
}

export const SPIKE_TOP_LEVEL: readonly string[] = ["menu", "toolbar", "unfiled", "mobile"];

export function createInitialSpikeDoc(): SpikeDoc {
  const doc: SpikeDoc = {};
  const add = (
    id: string,
    title: string,
    kind: SpikeKind,
    parentId: string | null,
    opts?: { locked?: boolean },
  ) => {
    doc[id] = { id, title, kind, locked: opts?.locked ?? false, parentId, children: [] };
    if (parentId) doc[parentId].children.push(id);
  };

  add("menu", "Bookmarks Menu", "folder", null, { locked: true });
  add("folderA", "Mozilla Firefox", "folder", "menu");
  add("bA", "Firefox Help", "bookmark", "folderA");
  add("bB", "Firefox Release Notes", "bookmark", "folderA");
  add("sep1", "Separator", "separator", "menu");
  for (let i = 1; i <= 28; i += 1) {
    add(`bm${String(i).padStart(2, "0")}`, `Bookmark ${String(i).padStart(2, "0")}`, "bookmark", "menu");
  }

  add("toolbar", "Bookmarks Toolbar", "folder", null, { locked: true });
  add("t1", "Getting Started", "bookmark", "toolbar");
  add("t2", "Toolbar Folder", "folder", "toolbar");
  add("t2a", "Nested Toolbar Bookmark", "bookmark", "t2");

  add("unfiled", "Other Bookmarks", "folder", null, { locked: true });
  add("u1", "Unsorted Bookmark", "bookmark", "unfiled");

  add("mobile", "Mobile Bookmarks", "folder", null, { locked: true });
  return doc;
}

export interface SpikeRow {
  id: string;
  depth: number;
}

export function flattenSpikeRows(doc: SpikeDoc, expanded: ReadonlySet<string>): SpikeRow[] {
  const rows: SpikeRow[] = [];
  const walk = (id: string, depth: number) => {
    const node = doc[id];
    if (!node) return;
    rows.push({ id, depth });
    if (expanded.has(id) && node.children.length > 0) {
      for (const childId of node.children) walk(childId, depth + 1);
    }
  };
  for (const id of SPIKE_TOP_LEVEL) walk(id, 0);
  return rows;
}

function isDescendant(doc: SpikeDoc, candidateId: string, ancestorId: string): boolean {
  let cur: string | null = candidateId;
  while (cur) {
    if (cur === ancestorId) return true;
    cur = doc[cur]?.parentId ?? null;
  }
  return false;
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export function resolveSpikeDrop(
  doc: SpikeDoc,
  payloadIds: readonly string[],
  targetPane: PaneId,
  targetId: string,
  zone: DropZone,
  mode: DragMode,
): SpikeDrop {
  const base: SpikeDrop = {
    targetPane,
    targetId,
    zone,
    parentId: "",
    index: 0,
    mode,
    payloadIds: [...payloadIds],
    valid: false,
  };

  if (payloadIds.length === 0) return { ...base, reason: "Nothing to drag" };

  for (const id of payloadIds) {
    const node = doc[id];
    if (!node) return { ...base, reason: "Dragged node no longer exists" };
    if (node.locked) return { ...base, reason: "Built-in roots cannot be moved or copied" };
    if (isDescendant(doc, targetId, id)) {
      return { ...base, reason: "Cannot drop a node into itself or a descendant" };
    }
  }

  const target = doc[targetId];
  if (!target) return { ...base, reason: "Unknown drop target" };

  let parentId: string;
  if (zone === "into") {
    if (target.kind !== "folder") return { ...base, reason: "Only folders accept drops into them" };
    parentId = target.id;
  } else {
    if (target.locked) return { ...base, reason: "Built-in roots cannot be reordered" };
    if (target.parentId === null) return { ...base, reason: "Document root is not a drop target" };
    parentId = target.parentId;
  }

  const parent = doc[parentId];
  if (!parent) return { ...base, reason: "Unknown destination folder" };

  const payloadSet = new Set(payloadIds);
  const baseChildren = parent.children.filter((id) => !payloadSet.has(id));
  let index: number;
  if (zone === "into") {
    index = baseChildren.length;
  } else {
    const targetIndex = baseChildren.indexOf(targetId);
    if (targetIndex < 0) return { ...base, reason: "Invalid destination" };
    index = zone === "before" ? targetIndex : targetIndex + 1;
  }

  if (mode === "move") {
    const lockedParents = new Set<string>();
    for (const id of payloadIds) {
      const p = doc[id].parentId;
      if (p && doc[p]?.locked) lockedParents.add(p);
    }
    for (const lockedParentId of lockedParents) {
      const remaining = doc[lockedParentId].children.filter((id) => !payloadSet.has(id));
      if (remaining.length === 0 && parentId !== lockedParentId) {
        return { ...base, reason: "Cannot empty a built-in root" };
      }
    }
  }

  if (mode === "move") {
    const allFromParent = payloadIds.every((id) => doc[id].parentId === parentId);
    if (allFromParent) {
      const current = parent.children;
      const without = current.filter((id) => !payloadSet.has(id));
      const result = [...without.slice(0, index), ...payloadIds, ...without.slice(index)];
      if (arraysEqual(current, result)) {
        return { ...base, parentId, index, noOp: true, reason: "No change" };
      }
    }
  }

  return { ...base, parentId, index, valid: true };
}

export interface SpikeApplyResult {
  doc: SpikeDoc;
  insertedIds: string[];
}

/** Applies a valid resolved drop completely (move or copy) to a cloned doc. */
export function applySpikeDrop(doc: SpikeDoc, drop: SpikeDrop): SpikeApplyResult {
  const next: SpikeDoc = {};
  for (const [id, node] of Object.entries(doc)) {
    next[id] = { ...node, children: [...node.children] };
  }

  if (drop.mode === "move") {
    const payloadSet = new Set(drop.payloadIds);
    for (const id of drop.payloadIds) {
      const node = next[id];
      if (node.parentId && next[node.parentId]) {
        next[node.parentId].children = next[node.parentId].children.filter((child) => !payloadSet.has(child));
      }
      node.parentId = drop.parentId;
    }
    next[drop.parentId].children.splice(drop.index, 0, ...drop.payloadIds);
    return { doc: next, insertedIds: [...drop.payloadIds] };
  }

  let copySeq = 0;
  const copySubtree = (oldId: string, newParentId: string): string => {
    const oldNode = doc[oldId];
    let newId: string;
    do {
      copySeq += 1;
      newId = `${oldId}-copy-${copySeq}`;
    } while (next[newId] || doc[newId]);
    next[newId] = {
      ...oldNode,
      id: newId,
      locked: false,
      parentId: newParentId,
      children: [],
    };
    next[newId].children = oldNode.children.map((childId) => copySubtree(childId, newId));
    return newId;
  };

  const insertedIds = drop.payloadIds.map((id) => copySubtree(id, drop.parentId));
  next[drop.parentId].children.splice(drop.index, 0, ...insertedIds);
  return { doc: next, insertedIds };
}
