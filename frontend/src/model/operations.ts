/**
 * Pure document operations (plan §7): move/reorder/reparent, copy, edit,
 * paste/copy materialization. Each operation returns a new state without
 * mutating the input; no-op and rejected operations leave state untouched.
 */
import type {
  DocumentState,
  DocNode,
  NodeId,
  OperationEnv,
  OperationResult,
} from "./types";
import {
  BUILTIN_FOLDER_ROOTS,
  allocateFreshIdentity,
  createFolder,
  createSeparator,
  getKindFromObject,
  getDisplayName,
  getEditableFieldValue,
  getNumericId,
  touchNodeRaw,
  validateFieldEdit,
  withRawField,
  withoutRawField,
  cloneJsonValue,
  hasOwn,
  setOwn,
  rewriteCopiedReferences,
  MAX_DOCUMENT_DEPTH,
} from "../schema/places/adapter";
import {
  exceedsMaxDepthAt,
  getSubtreeHeight,
  isDescendant,
  isLockedForMutation,
  validateDestination,
} from "./guards";
import { payloadSelection } from "./selection";
import { planDelete } from "./delete";
import { planFolderInside } from "./folder";
import { planSeparatorBelow } from "./separator";
import { resolveDrop, type DropMode, type DropTarget } from "./dnd";

export interface CopiedTreeNode {
  oldId: NodeId;
  raw: Record<string, unknown>;
  children: CopiedTreeNode[];
}

export interface NodeEditPatch {
  title?: string;
  uri?: string;
  tags?: string[] | string | null;
}

function failure(state: DocumentState, error: string): OperationResult {
  return { state, ok: false, changed: false, error };
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function resolvePayloadIds(
  state: DocumentState,
  rawIds: readonly NodeId[],
  verb: "move" | "copy",
): { ids: NodeId[] } | { error: string } {
  if (rawIds.length === 0) return { error: "Nothing selected." };
  for (const id of rawIds) {
    if (!state.nodes[id]) return { error: `Node "${id}" not found.` };
  }
  const ids = payloadSelection(state, rawIds);
  if (ids.length === 0) {
    if (rawIds.some((id) => isLockedForMutation(state, id))) {
      return { error: "Built-in and locked root nodes cannot be moved or copied." };
    }
    return { error: `Nothing to ${verb}.` };
  }
  return { ids };
}

function cloneRawDeep(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    if (key === "children") continue;
    setOwn(out, key, cloneJsonValue(raw[key]));
  }
  return out;
}

/** Deep immutable snapshot of selected subtrees (used by copy/clipboard). */
export function snapshotSubtrees(
  state: DocumentState,
  ids: readonly NodeId[],
): CopiedTreeNode[] {
  const snapshotNode = (id: NodeId): CopiedTreeNode => {
    const node = state.nodes[id];
    return {
      oldId: id,
      raw: cloneRawDeep(node.raw),
      children: node.children.map(snapshotNode),
    };
  };
  return ids.map(snapshotNode);
}

interface TempCopy {
  oldId: NodeId;
  newId: NodeId;
  parentId: NodeId;
  raw: Record<string, unknown>;
  children: TempCopy[];
}

function copiedTreeHeight(tree: CopiedTreeNode): number {
  let max = 0;
  const stack: Array<{ node: CopiedTreeNode; height: number }> = [{ node: tree, height: 0 }];
  while (stack.length > 0) {
    const item = stack.pop()!;
    if (item.height > max) max = item.height;
    for (const child of item.node.children) {
      stack.push({ node: child, height: item.height + 1 });
    }
  }
  return max;
}

/**
 * Materializes copied subtrees into a state at `insertIndex` of `parentId`,
 * assigning fresh guids/ids/timestamps, dropping `root`, deep-cloning unknown
 * fields and rewriting copied `place:parent=` references.
 */
export function insertCopiedTrees(
  state: DocumentState,
  trees: readonly CopiedTreeNode[],
  parentId: NodeId,
  insertIndex: number,
  env: OperationEnv,
): OperationResult {
  if (trees.length === 0) return failure(state, "Nothing to copy.");
  const destCheck = validateDestination(state, parentId);
  if ("error" in destCheck) return failure(state, destCheck.error);

  for (const tree of trees) {
    if (
      state.nodes[tree.oldId] &&
      (parentId === tree.oldId || isDescendant(state, parentId, tree.oldId))
    ) {
      return failure(state, "Cannot copy a node into itself or its descendants.");
    }
  }

  const copiedHeights = trees.map((tree) => copiedTreeHeight(tree));
  if (exceedsMaxDepthAt(state, parentId, copiedHeights)) {
    return failure(
      state,
      `Copy would exceed the maximum tree depth of ${MAX_DOCUMENT_DEPTH}.`,
    );
  }

  const takenGuids = new Set<string>();
  for (const id of Object.keys(state.nodes)) takenGuids.add(id);

  const takenIds = new Set<number>();
  for (const node of Object.values(state.nodes)) {
    const id = getNumericId(node);
    if (id !== null) takenIds.add(id);
  }

  let nextHighWater = state.nextId;

  const now = env.now();
  const temps: TempCopy[] = [];
  let allocationFailed = false;

  const materialize = (tree: CopiedTreeNode, newParentId: NodeId): TempCopy | null => {
    const identity = allocateFreshIdentity(
      env,
      takenGuids,
      takenIds,
      nextHighWater,
    );
    if (!identity) {
      allocationFailed = true;
      return null;
    }
    nextHighWater = identity.nextHighWater;
    const newId = identity.guid;
    const newNumericId = identity.id;
    let raw = cloneRawDeep(tree.raw);
    raw = withRawField(raw, "guid", newId);
    raw = withRawField(raw, "id", newNumericId);
    raw = withRawField(raw, "dateAdded", now);
    raw = withRawField(raw, "lastModified", now);
    raw = withoutRawField(raw, "root");
    const temp: TempCopy = {
      oldId: tree.oldId,
      newId,
      parentId: newParentId,
      raw,
      children: [],
    };
    temps.push(temp);
    for (const child of tree.children) {
      const childTemp = materialize(child, newId);
      if (!childTemp) return null;
      temp.children.push(childTemp);
    }
    return temp;
  };

  const topTemps: TempCopy[] = [];
  for (const tree of trees) {
    const temp = materialize(tree, parentId);
    if (!temp || allocationFailed) {
      return failure(state, "Could not allocate fresh identities for the copy.");
    }
    topTemps.push(temp);
  }

  // Rewrite place:parent=<copied guid> after the full old->new map exists.
  const guidMap = new Map<string, string>();
  for (const temp of temps) guidMap.set(temp.oldId, temp.newId);
  for (const temp of temps) {
    temp.raw = rewriteCopiedReferences(temp.raw, guidMap);
  }

  const newNodes: Record<NodeId, DocNode> = { ...state.nodes };
  for (const temp of temps) {
    const node: DocNode = {
      id: temp.newId,
      kind: getKindFromObject(temp.raw),
      parentId: temp.parentId,
      children: temp.children.map((child) => child.newId),
      raw: temp.raw,
    };
    setOwn(newNodes, temp.newId, node);
  }

  const dest = state.nodes[parentId];
  const clamped = Math.max(0, Math.min(insertIndex, dest.children.length));
  const insertedIds = topTemps.map((temp) => temp.newId);
  const destChildren = [
    ...dest.children.slice(0, clamped),
    ...insertedIds,
    ...dest.children.slice(clamped),
  ];
  newNodes[parentId] = {
    ...dest,
    children: destChildren,
    raw: touchNodeRaw(dest.raw, now),
  };

  return {
    state: {
      ...state,
      nodes: newNodes,
      nextId: Math.max(state.nextId, nextHighWater),
      dirty: true,
    },
    ok: true,
    changed: true,
    insertedIds,
    destinationParentId: parentId,
  };
}

/**
 * Copy selected subtrees. Fresh guid+id for every node, fresh timestamps,
 * no title suffix, deep-cloned unknown fields, place references rewritten.
 * `insertIndex` is an index into the destination's existing children.
 */
export function copyNodes(
  state: DocumentState,
  rawIds: readonly NodeId[],
  parentId: NodeId,
  insertIndex: number,
  env: OperationEnv,
): OperationResult {
  const payload = resolvePayloadIds(state, rawIds, "copy");
  if ("error" in payload) return failure(state, payload.error);
  const destCheck = validateDestination(state, parentId);
  if ("error" in destCheck) return failure(state, destCheck.error);

  for (const id of payload.ids) {
    if (parentId === id || isDescendant(state, parentId, id)) {
      return failure(state, "Cannot copy a node into itself or its descendants.");
    }
  }

  if (exceedsMaxDepthAt(state, parentId, payload.ids.map((id) => getSubtreeHeight(state, id)))) {
    return failure(
      state,
      `Copy would exceed the maximum tree depth of ${MAX_DOCUMENT_DEPTH}.`,
    );
  }

  const trees = snapshotSubtrees(state, payload.ids);
  return insertCopiedTrees(state, trees, parentId, insertIndex, env);
}

/**
 * Delete complete subtrees after strict atomic planning. Only surviving
 * parents of top-level payload nodes are touched; all other surviving nodes
 * and raw fields retain their identities and values.
 */
export function deleteNodes(
  state: DocumentState,
  ids: readonly NodeId[],
  env: OperationEnv,
): OperationResult {
  const planned = planDelete(state, ids);
  if (!planned.ok) return failure(state, planned.error);

  const removedSet = new Set(planned.removedIds);
  const topSet = new Set(planned.topIds);
  const newNodes: Record<NodeId, DocNode> = { ...state.nodes };
  for (const id of planned.removedIds) delete newNodes[id];

  const affectedParents = new Set<NodeId>();
  for (const id of planned.topIds) {
    const parentId = state.nodes[id].parentId;
    if (parentId !== null && !removedSet.has(parentId)) affectedParents.add(parentId);
  }

  const now = env.now();
  for (const parentId of affectedParents) {
    const parent = state.nodes[parentId];
    if (!parent) continue;
    newNodes[parentId] = {
      ...parent,
      children: parent.children.filter((childId) => !topSet.has(childId)),
      raw: touchNodeRaw(parent.raw, now),
    };
  }

  return {
    state: { ...state, nodes: newNodes, dirty: true },
    ok: true,
    changed: true,
    removedIds: [...planned.removedIds],
  };
}

/** Append one canonical empty folder as the target folder's last child. */
export function insertFolderInside(
  state: DocumentState,
  targetId: NodeId,
  env: OperationEnv,
): OperationResult {
  const planned = planFolderInside(state, targetId);
  if (!planned.ok) return failure(state, planned.error);
  const { parentId, insertIndex } = planned.plan;

  let now: number;
  try {
    now = env.now();
  } catch {
    return failure(state, "Could not read the timestamp for the folder.");
  }
  if (!Number.isSafeInteger(now) || now < 0) {
    return failure(state, "Could not create the folder with a valid timestamp.");
  }

  const takenGuids = new Set<string>(Object.keys(state.nodes));
  const takenIds = new Set<number>();
  for (const node of Object.values(state.nodes)) {
    const id = getNumericId(node);
    if (id !== null) takenIds.add(id);
  }
  const created = createFolder(
    insertIndex,
    now,
    env,
    takenGuids,
    takenIds,
    state.nextId,
  );
  if (!created) {
    return failure(state, "Could not allocate fresh identities for the folder.");
  }

  const parent = state.nodes[parentId];
  const newNodes: Record<NodeId, DocNode> = { ...state.nodes };
  setOwn(newNodes, created.guid, {
    id: created.guid,
    kind: "folder",
    parentId,
    children: [],
    raw: created.raw,
  });
  const children = [...parent.children];
  children.push(created.guid);
  newNodes[parentId] = {
    ...parent,
    children,
    raw: touchNodeRaw(parent.raw, now),
  };

  return {
    state: {
      ...state,
      nodes: newNodes,
      nextId: Math.max(state.nextId, created.nextHighWater),
      dirty: true,
    },
    ok: true,
    changed: true,
    insertedIds: [created.guid],
    destinationParentId: parentId,
  };
}

/** Insert one canonical separator immediately below a non-folder target. */
export function insertSeparatorBelow(
  state: DocumentState,
  targetId: NodeId,
  env: OperationEnv,
): OperationResult {
  const planned = planSeparatorBelow(state, targetId);
  if (!planned.ok) return failure(state, planned.error);
  const { parentId, insertIndex } = planned.plan;

  let now: number;
  try {
    now = env.now();
  } catch {
    return failure(state, "Could not read the timestamp for the separator.");
  }
  if (!Number.isSafeInteger(now) || now < 0) {
    return failure(state, "Could not create the separator with a valid timestamp.");
  }

  const takenGuids = new Set<string>(Object.keys(state.nodes));
  const takenIds = new Set<number>();
  for (const node of Object.values(state.nodes)) {
    const id = getNumericId(node);
    if (id !== null) takenIds.add(id);
  }
  const created = createSeparator(
    insertIndex,
    now,
    env,
    takenGuids,
    takenIds,
    state.nextId,
  );
  if (!created) {
    return failure(state, "Could not allocate fresh identities for the separator.");
  }

  const parent = state.nodes[parentId];
  const newNodes: Record<NodeId, DocNode> = { ...state.nodes };
  setOwn(newNodes, created.guid, {
    id: created.guid,
    kind: "separator",
    parentId,
    children: [],
    raw: created.raw,
  });
  const children = [...parent.children];
  children.splice(insertIndex, 0, created.guid);
  newNodes[parentId] = {
    ...parent,
    children,
    raw: touchNodeRaw(parent.raw, now),
  };

  return {
    state: {
      ...state,
      nodes: newNodes,
      nextId: Math.max(state.nextId, created.nextHighWater),
      dirty: true,
    },
    ok: true,
    changed: true,
    insertedIds: [created.guid],
    destinationParentId: parentId,
  };
}

/**
 * Move/reorder/reparent selected nodes. `insertIndex` is an index into the
 * destination's children after moved payload nodes have been removed (matching
 * resolveDrop's computed index). No-op moves return changed: false without
 * touching timestamps.
 */
export function moveNodes(
  state: DocumentState,
  rawIds: readonly NodeId[],
  parentId: NodeId,
  insertIndex: number,
  env: OperationEnv,
): OperationResult {
  const payload = resolvePayloadIds(state, rawIds, "move");
  if ("error" in payload) return failure(state, payload.error);
  const ids = payload.ids;

  const destCheck = validateDestination(state, parentId);
  if ("error" in destCheck) return failure(state, destCheck.error);

  for (const id of ids) {
    if (parentId === id || isDescendant(state, parentId, id)) {
      return failure(state, "Cannot move a node into itself or its descendants.");
    }
  }

  if (exceedsMaxDepthAt(state, parentId, ids.map((id) => getSubtreeHeight(state, id)))) {
    return failure(
      state,
      `Move would exceed the maximum tree depth of ${MAX_DOCUMENT_DEPTH}.`,
    );
  }

  const idSet = new Set(ids);

  // D14 mutation guard: never move the last direct child out of a built-in root.
  for (const builtin of BUILTIN_FOLDER_ROOTS) {
    const rootNode = state.nodes[builtin.guid];
    if (!rootNode) continue;
    if (!rootNode.children.some((childId) => idSet.has(childId))) continue;
    const remaining = rootNode.children.filter((childId) => !idSet.has(childId));
    if (remaining.length === 0 && parentId !== builtin.guid) {
      const label = getDisplayName(rootNode) || builtin.label;
      return failure(state, `Cannot empty the built-in root "${label}".`);
    }
  }

  const affectedParents = new Set<NodeId>();
  for (const id of ids) {
    const oldParent = state.nodes[id].parentId;
    if (oldParent) affectedParents.add(oldParent);
  }

  const newNodes: Record<NodeId, DocNode> = { ...state.nodes };
  for (const pid of affectedParents) {
    const parent = newNodes[pid];
    newNodes[pid] = {
      ...parent,
      children: parent.children.filter((childId) => !idSet.has(childId)),
    };
  }

  const destBefore = newNodes[parentId];
  const insertAt = Math.max(0, Math.min(insertIndex, destBefore.children.length));
  const destChildren = [...destBefore.children];
  destChildren.splice(insertAt, 0, ...ids);
  newNodes[parentId] = { ...destBefore, children: destChildren };

  for (const id of ids) {
    newNodes[id] = { ...newNodes[id], parentId };
  }

  let changed = false;
  for (const id of ids) {
    if (state.nodes[id].parentId !== parentId) changed = true;
  }
  const touchedParents = new Set<NodeId>([...affectedParents, parentId]);
  for (const pid of touchedParents) {
    if (!arraysEqual(state.nodes[pid].children, newNodes[pid].children)) changed = true;
  }
  if (!changed) {
    return { state, ok: true, changed: false, noOp: true };
  }

  const now = env.now();
  for (const id of ids) {
    const node = newNodes[id];
    newNodes[id] = { ...node, raw: touchNodeRaw(node.raw, now) };
  }
  for (const pid of touchedParents) {
    const parent = newNodes[pid];
    newNodes[pid] = { ...parent, raw: touchNodeRaw(parent.raw, now) };
  }

  return {
    state: { ...state, nodes: newNodes, dirty: true },
    ok: true,
    changed: true,
    insertedIds: [...ids],
    destinationParentId: parentId,
  };
}

/** Resolve a drop and apply the corresponding move/copy command. */
export function applyDrop(
  state: DocumentState,
  mode: DropMode,
  payloadIds: readonly NodeId[],
  target: DropTarget,
  env: OperationEnv,
): OperationResult {
  const resolved = resolveDrop(mode, payloadIds, target, state);
  if (!resolved.ok) return failure(state, resolved.error);
  if (mode === "move" && resolved.noOp) {
    return { state, ok: true, changed: false, noOp: true };
  }
  const result =
    mode === "move"
      ? moveNodes(state, resolved.payloadIds, resolved.parentId, resolved.index, env)
      : copyNodes(state, resolved.payloadIds, resolved.parentId, resolved.index, env);
  if (!result.ok) return result;
  return { ...result, destinationParentId: resolved.parentId };
}

/**
 * Edit title/uri/tags on one node. Invalid edits never mutate state,
 * timestamps or history; committing identical values is a no-op.
 */
export function editNode(
  state: DocumentState,
  nodeId: NodeId,
  patch: NodeEditPatch,
  env: OperationEnv,
): OperationResult {
  const node = state.nodes[nodeId];
  if (!node) return failure(state, `Node "${nodeId}" not found.`);
  if (isLockedForMutation(state, nodeId)) {
    return failure(state, "This node is read-only.");
  }
  if (node.kind === "opaque") {
    return failure(state, "Opaque node fields are read-only.");
  }

  const warnings: string[] = [];
  let newRaw = node.raw;
  let changed = false;

  if (patch.title !== undefined) {
    const check = validateFieldEdit(node.kind, "title", patch.title);
    if (!check.ok) return failure(state, check.error ?? "Invalid title.");
    if (check.warning) warnings.push(check.warning);
    if (getEditableFieldValue(node, "title") !== check.normalized) {
      newRaw = withRawField(newRaw, "title", check.normalized);
      changed = true;
    }
  }

  if (patch.uri !== undefined) {
    const check = validateFieldEdit(node.kind, "uri", patch.uri);
    if (!check.ok) return failure(state, check.error ?? "Invalid URI.");
    if (check.warning) warnings.push(check.warning);
    if (getEditableFieldValue(node, "uri") !== check.normalized) {
      newRaw = withRawField(newRaw, "uri", check.normalized);
      changed = true;
    }
  }

  if (patch.tags !== undefined) {
    const check = validateFieldEdit(node.kind, "tags", patch.tags);
    if (!check.ok) return failure(state, check.error ?? "Invalid tags.");
    if (check.warning) warnings.push(check.warning);
    if (check.normalized === undefined) {
      if (hasOwn(node.raw, "tags")) {
        newRaw = withoutRawField(newRaw, "tags");
        changed = true;
      }
    } else if (getEditableFieldValue(node, "tags") !== check.normalized) {
      newRaw = withRawField(newRaw, "tags", check.normalized);
      changed = true;
    }
  }

  if (!changed) {
    return { state, ok: true, changed: false, noOp: true, warnings };
  }

  const now = env.now();
  const newNodes: Record<NodeId, DocNode> = { ...state.nodes };
  newNodes[nodeId] = { ...node, raw: touchNodeRaw(newRaw, now) };

  if (node.parentId) {
    const parent = state.nodes[node.parentId];
    if (parent) {
      newNodes[node.parentId] = { ...parent, raw: touchNodeRaw(parent.raw, now) };
    }
  }

  return {
    state: { ...state, nodes: newNodes, dirty: true },
    ok: true,
    changed: true,
    warnings: warnings.length > 0 ? warnings : undefined,
  };
}
