/**
 * Folder sorting (plan §7.1, §16.1): direct children only, separators split
 * children into sections, each section sorted independently and stably by
 * raw title using an injectable collation comparator.
 */
import type { DocumentState, DocNode, NodeId, OperationEnv, OperationResult } from "./types";
import { friendlyLabelForMarker } from "../schema/places/kinds";
import { touchNodeRaw } from "../schema/places/fields";
import { isExtraRootSubtree } from "./guards";

export type TitleComparator = (a: string, b: string) => number;

/** Default collation: locale-aware, numeric, case/accent-insensitive. */
export function createTitleComparator(locale?: string): TitleComparator {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  return (a, b) => collator.compare(a, b);
}

export function getNodeTitle(node: DocNode | undefined): string {
  const title = node?.raw.title;
  return typeof title === "string" ? title : "";
}

/**
 * Pure section sort. Separator nodes (kind === "separator") stay at their
 * existing indices and are never moved; each maximal run of non-separators is
 * sorted independently. Stable: equal titles keep original relative order.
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
    }));
    withPositions.sort((a, b) => {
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

export function describeSortMessage(
  state: DocumentState,
  folderId: NodeId,
): string {
  const folder = state.nodes[folderId];
  if (!folder) return "Sorted";
  const label =
    friendlyLabelForMarker(folder.raw.root) ??
    (typeof folder.raw.title === "string" && folder.raw.title !== "" ? folder.raw.title : folderId);
  const { items, sections } = describeFolderSections(folder.children, state.nodes);
  return `Sorted '${label}' — ${items} item${items === 1 ? "" : "s"} in ${sections} section${sections === 1 ? "" : "s"}`;
}
