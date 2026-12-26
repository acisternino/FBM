/**
 * Folder sorting (plan §7.1, §16.1): direct children only, separators split
 * children into sections, and each section sorts folders first then
 * non-folders, stably by raw title using an injectable collation comparator.
 */
import type { DocumentState, DocNode, NodeId, OperationEnv, OperationResult } from "./types";
import {
  getDisplayName,
  getNodeTitle,
  touchNodeRaw,
} from "../schema/places/adapter";
import { isExtraRootSubtree } from "./guards";

export type TitleComparator = (a: string, b: string) => number;

/** Default collation: locale-aware, numeric, case/accent-insensitive. */
export function createTitleComparator(locale?: string): TitleComparator {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  return (a, b) => collator.compare(a, b);
}

export { getNodeTitle } from "../schema/places/adapter";

/**
 * Pure section sort. Separator nodes (kind === "separator") stay at their
 * existing indices and are never moved; each maximal run of non-separators is
 * sorted independently with folders first, then non-folders. Stable: equal
 * titles within a group keep original relative order.
 */
export function sortFolderChildren(
  children: readonly NodeId[],
  nodes: Readonly<Record<NodeId, DocNode>>,
  compare: TitleComparator = createTitleComparator(),
): NodeId[] {
  const result: NodeId[] = [];
  let section: NodeId[] = [];

  const flushSection = () => {
    if (section.length === 0) return;
    const withPositions = section.map((id, position) => ({
      id,
      position,
      title: getNodeTitle(nodes[id]),
      isFolder: nodes[id]?.kind === "folder",
    }));
    withPositions.sort((a, b) => {
      // Firefox-like ordering: folders first within each section, then
      // non-folder nodes, each group sorted by title. Ties stay stable.
      if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
      const cmp = compare(a.title, b.title);
      return cmp !== 0 ? cmp : a.position - b.position;
    });
    result.push(...withPositions.map((item) => item.id));
    section = [];
  };

  for (const id of children) {
    const node = nodes[id];
    if (node?.kind === "separator") {
      flushSection();
      result.push(id);
    } else {
      section.push(id);
    }
  }
  flushSection();
  return result;
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/**
 * Sort one folder's direct children as one undoable command. Updates
 * lastModified on the folder and on every child whose position changed
 * (clamped >= dateAdded); separators and unchanged positions are untouched.
 */
export function sortFolder(
  state: DocumentState,
  folderId: NodeId,
  env: OperationEnv,
  compare: TitleComparator = createTitleComparator(),
): OperationResult {
  const folder = state.nodes[folderId];
  if (!folder) {
    return { state, ok: false, changed: false, error: `Folder "${folderId}" not found.` };
  }
  if (folderId === state.rootId) {
    return { state, ok: false, changed: false, error: "The document root cannot be sorted." };
  }
  if (isExtraRootSubtree(state, folderId)) {
    return { state, ok: false, changed: false, error: "This root-level node is read-only." };
  }
  if (folder.kind !== "folder") {
    return { state, ok: false, changed: false, error: "Only folders can be sorted." };
  }

  const newChildren = sortFolderChildren(folder.children, state.nodes, compare);
  if (arraysEqual(folder.children, newChildren)) {
    return { state, ok: true, changed: false, noOp: true };
  }

  const oldPositions = new Map<NodeId, number>();
  folder.children.forEach((id, index) => oldPositions.set(id, index));

  const now = env.now();
  const newNodes: Record<NodeId, DocNode> = { ...state.nodes };
  for (let index = 0; index < newChildren.length; index += 1) {
    const id = newChildren[index];
    if (oldPositions.get(id) === index) continue;
    const child = newNodes[id];
    if (!child) continue;
    newNodes[id] = { ...child, raw: touchNodeRaw(child.raw, now) };
  }
  newNodes[folderId] = {
    ...folder,
    children: newChildren,
    raw: touchNodeRaw(folder.raw, now),
  };

  return {
    state: { ...state, nodes: newNodes, dirty: true },
    ok: true,
    changed: true,
    destinationParentId: folderId,
  };
}

/** Human-readable count for status messages: "12 items in 3 sections". */
export function describeFolderSections(
  children: readonly NodeId[],
  nodes: Readonly<Record<NodeId, DocNode>>,
): { items: number; sections: number } {
  let sections = 0;
  let inSection = false;
  let items = 0;
  for (const id of children) {
    const node = nodes[id];
    if (node?.kind === "separator") {
      inSection = false;
      continue;
    }
    items += 1;
    if (!inSection) {
      sections += 1;
      inSection = true;
    }
  }
  return { items, sections };
}

/** True when at least one separator-delimited section has >= 2 members. */
export function hasSortableSection(
  children: readonly NodeId[],
  nodes: Readonly<Record<NodeId, DocNode>>,
): boolean {
  let members = 0;
  for (const id of children) {
    const node = nodes[id];
    if (node?.kind === "separator") {
      if (members >= 2) return true;
      members = 0;
    } else {
      members += 1;
    }
  }
  return members >= 2;
}

/** Context-menu availability: folder (including built-ins) with a sortable section. */
export function canSortFolder(state: DocumentState, folderId: NodeId): boolean {
  const folder = state.nodes[folderId];
  if (
    !folder ||
    folder.kind !== "folder" ||
    folderId === state.rootId ||
    isExtraRootSubtree(state, folderId)
  ) {
    return false;
  }
  return hasSortableSection(folder.children, state.nodes);
}

export function describeSortMessage(
  state: DocumentState,
  folderId: NodeId,
): string {
  const folder = state.nodes[folderId];
  if (!folder) return "Sorted";
  const label = getDisplayName(folder) || folderId;
  const { items, sections } = describeFolderSections(folder.children, state.nodes);
  return `Sorted '${label}' — ${items} item${items === 1 ? "" : "s"} in ${sections} section${sections === 1 ? "" : "s"}`;
}
