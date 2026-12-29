import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { canSortFolder } from "../model/sort";
import { planFolderInside } from "../model/folder";
import { planSeparatorBelow } from "../model/separator";
import { getOpenInFirefoxError } from "../model/openInFirefox";
import type { PaneId } from "../model/store";
import { getDisplayName } from "../schema/places/adapter";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";

function focusPaneTree(paneId: PaneId): void {
  document
    .querySelector<HTMLElement>(`[data-pane-tree="${paneId}"]`)
    ?.focus({ preventScroll: true });
}

interface ContextItem {
  id: "new-folder" | "sort" | "open" | "add";
  label: string;
  testId: string;
  enabled: boolean;
  description: string;
  action: () => void;
}

/** Shared pointer/keyboard context menu for folder and non-folder rows. */
export function ContextMenu() {
  const store = useAppStoreApi();
  const contextMenu = useAppStore((s) => s.contextMenu);
  const doc = useAppStore((s) => s.history?.present ?? null);
  const pendingDraft = useAppStore((s) => s.pendingEditorDraft);
  const pendingError = useAppStore((s) => s.pendingEditorError);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);

  const targetNode = contextMenu && doc ? doc.nodes[contextMenu.targetId] : null;
  const items: ContextItem[] = [];
  if (contextMenu && doc && targetNode) {
    const paneId = contextMenu.paneId;
    const targetId = contextMenu.targetId;
    if (targetNode.kind === "folder") {
      const folderTitle = getDisplayName(targetNode) || "(untitled)";
      const folderPlan = planFolderInside(doc, targetId);
      items.push({
        id: "new-folder",
        label: "New folder inside",
        testId: "context-menu-new-folder",
        enabled: folderPlan.ok,
        description: folderPlan.ok
          ? `Create a new folder at the end of "${folderTitle}"`
          : folderPlan.error,
        action: () => {
          store.getState().addFolderInside(paneId, targetId);
          focusPaneTree(paneId);
        },
      });
      const sortable = canSortFolder(doc, targetId);
      items.push({
        id: "sort",
        label: "Sort by title",
        testId: "context-menu-sort",
        enabled: sortable,
        description: sortable
          ? "Sort this folder's direct children by title within each section"
          : "This folder has no section with at least two items to sort",
        action: () => {
          store.getState().sortFolder(targetId, paneId);
          focusPaneTree(paneId);
        },
      });
    } else {
      const openReason = getOpenInFirefoxError(
        doc,
        targetId,
        pendingDraft,
        pendingError,
      );
      const title = getDisplayName(targetNode) || "(untitled)";
      items.push({
        id: "open",
        label: "Open in Firefox",
        testId: "context-menu-open",
        enabled: openReason === null,
        description: openReason ?? `Open "${title}" in Firefox`,
        action: () => {
          void store.getState().openInFirefox(paneId, targetId);
          focusPaneTree(paneId);
        },
      });
      const separatorPlan = planSeparatorBelow(doc, targetId);
      items.push({
        id: "add",
        label: "Add separator below",
        testId: "context-menu-add-separator",
        enabled: separatorPlan.ok,
        description: separatorPlan.ok
          ? `Insert a separator below "${title}"`
          : separatorPlan.error,
        action: () => {
          store.getState().addSeparatorBelow(paneId, targetId);
          focusPaneTree(paneId);
        },
      });
    }
  }
  const validTarget = Boolean(contextMenu && doc && targetNode && items.length > 0);
  const enabledItems = items.filter((item) => item.enabled);
  const itemKey = items.map((item) => `${item.id}:${item.enabled}`).join("|");

  useLayoutEffect(() => {
    if (!contextMenu) {
      setCoords(null);
      return;
    }
    const menuRect = menuRef.current?.getBoundingClientRect();
    const width = menuRect && menuRect.width > 0 ? menuRect.width : 224;
    const height = menuRect && menuRect.height > 0 ? menuRect.height : items.length * 34 + 12;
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
  }, [contextMenu, itemKey]);

  useLayoutEffect(() => {
    if (!contextMenu || !validTarget) return;
    const first = enabledItems[0];
    const element = first ? itemRefs.current[first.id] : null;
    if (element && !element.disabled) element.focus();
    else menuRef.current?.focus();
  }, [contextMenu, validTarget, itemKey]);

  const closeAndFocusTree = () => {
    if (!contextMenu) return;
    const paneId = contextMenu.paneId;
    store.getState().closeContextMenu();
    store.getState().activatePane(paneId);
    focusPaneTree(paneId);
  };

  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      closeAndFocusTree();
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [contextMenu, store]);

  useEffect(() => {
    if (!contextMenu) return;
    const onResize = () => store.getState().closeContextMenu();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [contextMenu, store]);

  if (!contextMenu || !doc || !validTarget) return null;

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
      if (enabledItems.length === 0) return;
      const currentIndex = enabledItems.findIndex(
        (item) => itemRefs.current[item.id] === document.activeElement,
      );
      let nextIndex = 0;
      if (event.key === "ArrowDown") {
        nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % enabledItems.length;
      } else if (event.key === "ArrowUp") {
        nextIndex =
          currentIndex < 0
            ? enabledItems.length - 1
            : (currentIndex - 1 + enabledItems.length) % enabledItems.length;
      } else if (event.key === "End") {
        nextIndex = enabledItems.length - 1;
      }
      const next = enabledItems[nextIndex];
      itemRefs.current[next.id]?.focus();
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
      {items.map((item) => {
        const reasonId = `context-menu-reason-${item.id}`;
        return (
          <div
            key={item.id}
            role="presentation"
            className="context-menu-item-wrapper"
            title={item.description}
          >
            <button
              ref={(element) => {
                itemRefs.current[item.id] = element;
              }}
              type="button"
              role="menuitem"
              className="context-menu-item"
              data-testid={item.testId}
              disabled={!item.enabled}
              aria-describedby={!item.enabled ? reasonId : undefined}
              onClick={item.action}
            >
              {item.label}
            </button>
            {!item.enabled && (
              <span id={reasonId} role="tooltip" className="context-menu-reason">
                {item.description}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
