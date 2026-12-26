import {
  memo,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { DocNode } from "../model/types";
import type { PaneId } from "../model/store";
import { getDisplayName } from "../schema/places/adapter";
import { isLockedForMutation } from "../model/guards";
import type { DropZone } from "../model/dnd";
import { useTreeDndApi } from "../dnd/TreeDndContext";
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
  dragging: boolean;
  dropZone: DropZone | null;
  contextTarget: boolean;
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
  dragging,
  dropZone,
  contextTarget,
  isMac,
}: TreeRowProps) {
  const store = useAppStoreApi();
  const dndApi = useTreeDndApi();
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
    const state = store.getState();
    const doc = state.history?.present ?? null;
    const pane = state.view.panes[paneId];
    const beforeSelection = [...pane.selection];
    const wasSelected = beforeSelection.includes(node.id);
    const primary = isMac ? event.metaKey : event.ctrlKey;
    const range = event.shiftKey;
    const toggle = primary && !range;
    const locked = !doc || !doc.nodes[node.id] || isLockedForMutation(doc, node.id);

    // Keep a multi-selection intact while pressing one of its rows so a
    // multi-item drag can start; a plain click collapses on pointerup.
    const deferCollapse =
      !locked && !range && !toggle && wasSelected && beforeSelection.length > 1;
    // Ctrl/Cmd-click on a selected row toggles it off on click-up, so
    // Ctrl/Cmd-drag from a selected row can start a copy drag (D12).
    const deferToggle = !locked && toggle && wasSelected;
    if (deferCollapse || deferToggle) {
      store.getState().activatePane(paneId);
    } else {
      store.getState().selectRow(paneId, node.id, { range, toggle });
    }

    const afterSelection = store.getState().view.panes[paneId].selection;
    const hasPointerId =
      typeof event.pointerId === "number" && Number.isFinite(event.pointerId);
    if (!locked && afterSelection.includes(node.id) && hasPointerId) {
      dndApi.beginPress({
        pointerId: event.pointerId,
        paneId,
        rowId: node.id,
        wasSelected: true,
        beforeSelection: [...afterSelection],
        deferCollapseOnPointerUp: deferCollapse,
        deferToggleOnPointerUp: deferToggle,
        clientX: event.clientX ?? 0,
        clientY: event.clientY ?? 0,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        sourceTitle: titleText,
      });
    }
  };

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (node.kind !== "folder") {
      if (store.getState().contextMenu) store.getState().closeContextMenu();
      return;
    }
    const tree = event.currentTarget.closest<HTMLElement>('[role="tree"]');
    tree?.focus({ preventScroll: true });
    store
      .getState()
      .openContextMenu(paneId, node.id, { x: event.clientX, y: event.clientY });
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
  if (dragging) classes.push("drag-source");
  if (dropZone) classes.push(`drop-${dropZone}`);
  if (contextTarget) classes.push("context-target");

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
      data-dragging={dragging ? "true" : undefined}
      data-drop-zone={dropZone ?? undefined}
      data-context-target={contextTarget ? "true" : undefined}
      data-testid={`tree-row-${paneId}-${node.id}`}
      style={{ paddingLeft: `${4 + depth * 16}px` }}
      onPointerDown={handlePointerDown}
      onContextMenu={handleContextMenu}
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
