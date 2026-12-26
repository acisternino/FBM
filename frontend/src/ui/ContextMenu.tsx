import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { canSortFolder } from "../model/sort";
import type { PaneId } from "../model/store";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";

function focusPaneTree(paneId: PaneId): void {
  document
    .querySelector<HTMLElement>(`[data-pane-tree="${paneId}"]`)
    ?.focus({ preventScroll: true });
}

/**
 * In-app tree context menu (plan §7.1). MVP holds "Sort by title" for folder
 * rows; anchored at pointer coordinates or below the focused row for keyboard
 * activation.
 */
export function ContextMenu() {
  const store = useAppStoreApi();
  const contextMenu = useAppStore((s) => s.contextMenu);
  const doc = useAppStore((s) => s.history?.present ?? null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRef = useRef<HTMLButtonElement | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);

  const targetNode = contextMenu && doc ? doc.nodes[contextMenu.targetId] : null;
  const validTarget = Boolean(
    contextMenu && doc && targetNode && targetNode.kind === "folder",
  );
  const sortable = Boolean(
    contextMenu && doc && validTarget && canSortFolder(doc, contextMenu.targetId),
  );

  useLayoutEffect(() => {
    if (!contextMenu) {
      setCoords(null);
      return;
    }
    const menuRect = menuRef.current?.getBoundingClientRect();
    const width = menuRect && menuRect.width > 0 ? menuRect.width : 196;
    const height = menuRect && menuRect.height > 0 ? menuRect.height : 34;
    let x: number;
    let y: number;
    if (contextMenu.position) {
      x = contextMenu.position.x;
      y = contextMenu.position.y;
    } else {
      const row = document.getElementById(
        `tree-row-${contextMenu.paneId}-${contextMenu.targetId}`,
      );
      const rowRect = row?.getBoundingClientRect();
      if (rowRect && (rowRect.width > 0 || rowRect.height > 0)) {
        x = rowRect.left + 4;
        y = rowRect.bottom + 2;
      } else {
        x = 8;
        y = 8;
      }
    }
    const viewportWidth =
      typeof window !== "undefined" && window.innerWidth > 0 ? window.innerWidth : 1024;
    const viewportHeight =
      typeof window !== "undefined" && window.innerHeight > 0 ? window.innerHeight : 768;
    x = Math.max(4, Math.min(x, Math.max(4, viewportWidth - width - 4)));
    y = Math.max(4, Math.min(y, Math.max(4, viewportHeight - height - 4)));
    setCoords((previous) =>
      previous && previous.left === x && previous.top === y ? previous : { left: x, top: y },
    );
  }, [contextMenu]);

  useLayoutEffect(() => {
    if (!contextMenu || !validTarget) return;
    if (itemRef.current && !itemRef.current.disabled) {
      itemRef.current.focus();
    } else {
      menuRef.current?.focus();
    }
  }, [contextMenu, validTarget, sortable]);

  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      store.getState().closeContextMenu();
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [contextMenu, store]);

  if (!contextMenu || !doc || !validTarget) return null;

  const closeAndFocusTree = () => {
    const activePane = store.getState().view.activePane;
    store.getState().closeContextMenu();
    focusPaneTree(activePane);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      closeAndFocusTree();
      return;
    }
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "Home" ||
      event.key === "End"
    ) {
      event.preventDefault();
      const item = itemRef.current;
      if (item && !item.disabled) item.focus();
    }
  };

  return (
    <div
      ref={menuRef}
      className="context-menu"
      role="menu"
      aria-label="Context menu"
      data-testid="context-menu"
      tabIndex={-1}
      style={{
        left: `${coords?.left ?? 8}px`,
        top: `${coords?.top ?? 8}px`,
      }}
      onKeyDown={handleKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      <button
        ref={itemRef}
        type="button"
        role="menuitem"
        className="context-menu-item"
        data-testid="context-menu-sort"
        disabled={!sortable}
        title={
          sortable
            ? "Sort this folder's direct children by title within each section"
            : "This folder has no section with at least two items to sort"
        }
        onClick={() => {
          const targetId = contextMenu.targetId;
          store.getState().sortFolder(targetId);
          focusPaneTree(store.getState().view.activePane);
        }}
      >
        Sort by title
      </button>
    </div>
  );
}
