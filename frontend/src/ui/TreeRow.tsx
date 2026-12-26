import { memo, type PointerEvent as ReactPointerEvent } from "react";
import type { DocNode } from "../model/types";
import type { PaneId } from "../model/store";
import { getDisplayName } from "../schema/places/adapter";
import { useAppStoreApi } from "./AppStoreContext";
import {
  BookmarkIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FolderIcon,
  OpaqueIcon,
  SeparatorIcon,
} from "./icons";

export interface TreeRowProps {
  paneId: PaneId;
  node: DocNode;
  depth: number;
  expanded: boolean;
  selected: boolean;
  cursor: boolean;
  cut: boolean;
  isMac: boolean;
}

function KindIcon({ kind }: { kind: DocNode["kind"] }) {
  if (kind === "folder") return <FolderIcon size={14} />;
  if (kind === "bookmark") return <BookmarkIcon size={14} />;
  if (kind === "separator") return <SeparatorIcon size={14} />;
  return <OpaqueIcon size={14} />;
}

export const TreeRow = memo(function TreeRow({
  paneId,
  node,
  depth,
  expanded,
  selected,
  cursor,
  cut,
  isMac,
}: TreeRowProps) {
  const store = useAppStoreApi();
  const hasChildren = node.children.length > 0;
  const displayName = getDisplayName(node);
  const titleText =
    node.kind === "separator"
      ? "Separator"
      : node.kind === "opaque"
        ? displayName || "Unknown (opaque)"
        : displayName || "(untitled)";

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const tree = event.currentTarget.closest<HTMLElement>('[role="tree"]');
    tree?.focus({ preventScroll: true });
    const primary = isMac ? event.metaKey : event.ctrlKey;
    store.getState().selectRow(paneId, node.id, {
      range: event.shiftKey,
      toggle: primary && !event.shiftKey,
    });
  };

  const handleChevronPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const tree = event.currentTarget.closest<HTMLElement>('[role="tree"]');
    tree?.focus({ preventScroll: true });
    store.getState().activatePane(paneId);
    store.getState().toggleExpanded(paneId, node.id);
  };

  const classes = ["tree-row"];
  if (selected) classes.push("selected");
  if (cursor) classes.push("cursor");
  if (cut) classes.push("cut");
  if (node.kind === "separator") classes.push("tree-row-separator");
  if (node.kind === "opaque") classes.push("tree-row-opaque");

  return (
    <div
      id={`tree-row-${paneId}-${node.id}`}
      role="treeitem"
      aria-level={depth + 1}
      aria-selected={selected}
      aria-expanded={hasChildren ? expanded : undefined}
      className={classes.join(" ")}
      data-row-id={node.id}
      data-pane={paneId}
      data-kind={node.kind}
      data-depth={depth}
      data-selected={selected ? "true" : undefined}
      data-cursor={cursor ? "true" : undefined}
      data-expanded={hasChildren ? String(expanded) : undefined}
      data-testid={`tree-row-${paneId}-${node.id}`}
      style={{ paddingLeft: `${4 + depth * 16}px` }}
      onPointerDown={handlePointerDown}
      onDoubleClick={() => {
        if (node.children.length > 0) {
          store.getState().toggleExpanded(paneId, node.id);
        }
      }}
    >
      {hasChildren ? (
        <button
          type="button"
          className="tree-chevron"
          tabIndex={-1}
          aria-label={`${expanded ? "Collapse" : "Expand"} ${titleText}`}
          aria-expanded={expanded}
          onPointerDown={handleChevronPointerDown}
          onDoubleClick={(event) => {
            event.stopPropagation();
          }}
        >
          {expanded ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
        </button>
      ) : (
        <span className="tree-chevron-spacer" aria-hidden="true" />
      )}
      <span className="tree-kind-icon" aria-hidden="true">
        <KindIcon kind={node.kind} />
      </span>
      {node.kind === "separator" ? (
        <>
          <span className="tree-separator-line" aria-hidden="true" />
          <span className="tree-badge">Separator</span>
        </>
      ) : (
        <>
          <span className="tree-title" title={displayName}>
            {titleText}
          </span>
          {node.kind === "opaque" && <span className="tree-badge">unknown</span>}
        </>
      )}
    </div>
  );
});
