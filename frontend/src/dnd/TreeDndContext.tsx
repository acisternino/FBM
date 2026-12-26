/**
 * Custom pointer-event tree drag-and-drop layer (Milestone 4, plan §8).
 * Pointer Events only (no HTML5 draggable/dragstart/dataTransfer).
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { NodeId } from "../model/types";
import type { PaneId } from "../model/store";
import {
  resolveDrop,
  type DropMode,
  type DropZone,
  type ResolveDropResult,
} from "../model/dnd";
import { isLockedForMutation } from "../model/guards";
import { isMacPlatform } from "../keys/platform";
import { useAppStoreApi } from "../ui/AppStoreContext";
import {
  AUTO_SCROLL_EDGE_PX,
  AUTO_SCROLL_STEP_PX,
  DRAG_THRESHOLD_PX,
  HOVER_EXPAND_MS,
  isCopyModifierState,
  zoneForRow,
} from "./dropZone";

export interface BeginPressInput {
  pointerId: number;
  paneId: PaneId;
  rowId: NodeId;
  wasSelected: boolean;
  beforeSelection: NodeId[];
  deferCollapseOnPointerUp: boolean;
  deferToggleOnPointerUp: boolean;
  clientX: number;
  clientY: number;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  sourceTitle: string;
}

export interface TreeDndApi {
  beginPress(input: BeginPressInput): void;
}

export interface DropIndicator {
  paneId: PaneId;
  rowId: NodeId;
  zone: DropZone;
}

export interface TreeDndView {
  active: boolean;
  payloadIds: NodeId[];
  dropIndicator: DropIndicator | null;
}

interface Modifiers {
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
}

interface PressSession {
  pointerId: number;
  paneId: PaneId;
  rowId: NodeId;
  wasSelected: boolean;
  beforeSelection: NodeId[];
  startX: number;
  startY: number;
  sourceTitle: string;
  deferCollapseOnPointerUp: boolean;
  deferToggleOnPointerUp: boolean;
}

interface ActiveDrag {
  pointerId: number;
  sourcePane: PaneId;
  sourceRowId: NodeId;
  sourceTitle: string;
  payloadIds: NodeId[];
  pointer: { x: number; y: number };
  mode: DropMode;
  target: { paneId: PaneId; rowId: NodeId; zone: DropZone } | null;
  resolved: ResolveDropResult | null;
  hover: { paneId: PaneId; rowId: NodeId } | null;
}

const EMPTY_PAYLOAD: NodeId[] = [];

const TreeDndApiContext = createContext<TreeDndApi | null>(null);
const TreeDndViewContext = createContext<TreeDndView>({
  active: false,
  payloadIds: EMPTY_PAYLOAD,
  dropIndicator: null,
});

export function useTreeDndApi(): TreeDndApi {
  const api = useContext(TreeDndApiContext);
  if (!api) throw new Error("TreeDndApiContext is missing");
  return api;
}

export function useTreeDndView(): TreeDndView {
  return useContext(TreeDndViewContext);
}

function scheduleFrame(callback: () => void): number {
  if (typeof window.requestAnimationFrame === "function") {
    return window.requestAnimationFrame(callback);
  }
  return window.setTimeout(callback, 16);
}

function cancelFrame(id: number): void {
  if (typeof window.cancelAnimationFrame === "function") {
    window.cancelAnimationFrame(id);
  } else {
    window.clearTimeout(id);
  }
}

export function TreeDndProvider({ children }: { children: ReactNode }) {
  const store = useAppStoreApi();
  const isMac = useMemo(() => isMacPlatform(), []);
  const [drag, setDrag] = useState<ActiveDrag | null>(null);

  const pressRef = useRef<PressSession | null>(null);
  const dragRef = useRef<ActiveDrag | null>(null);
  const modsRef = useRef<Modifiers>({ ctrl: false, meta: false, alt: false, shift: false });
  const hoverKeyRef = useRef<string | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const autoScrollDirRef = useRef<-1 | 0 | 1>(0);
  const autoScrollPaneRef = useRef<PaneId | null>(null);
  const rafRef = useRef<number | null>(null);
  const previousBodyCursor = useRef<string | null>(null);
  const previousBodyUserSelect = useRef<string | null>(null);

  const commitDrag = useCallback((next: ActiveDrag | null) => {
    dragRef.current = next;
    setDrag(next);
  }, []);

  const clearHover = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    hoverKeyRef.current = null;
  }, []);

  const stopAutoScroll = useCallback(() => {
    autoScrollDirRef.current = 0;
    autoScrollPaneRef.current = null;
    if (rafRef.current !== null) {
      cancelFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const restoreBodyStyles = useCallback(() => {
    if (previousBodyCursor.current !== null) {
      document.body.style.cursor = previousBodyCursor.current;
      previousBodyCursor.current = null;
    } else {
      document.body.style.cursor = "";
    }
    if (previousBodyUserSelect.current !== null) {
      document.body.style.userSelect = previousBodyUserSelect.current;
      previousBodyUserSelect.current = null;
    } else {
      document.body.style.userSelect = "";
    }
  }, []);

  const setBodyDragCursor = useCallback((cursor: string) => {
    if (previousBodyCursor.current === null) {
      previousBodyCursor.current = document.body.style.cursor;
    }
    document.body.style.cursor = cursor;
  }, []);

  const evaluateAt = useCallback(
    (clientX: number, clientY: number) => {
      const current = dragRef.current;
      if (!current) return;
      const doc = store.getState().history?.present ?? null;
      const mode: DropMode = isCopyModifierState(modsRef.current, isMac) ? "copy" : "move";
      let target: ActiveDrag["target"] = null;
      let resolved: ResolveDropResult | null = null;
      let hover: ActiveDrag["hover"] = null;

      const element =
        typeof document.elementFromPoint === "function"
          ? document.elementFromPoint(clientX, clientY)
          : null;
      const rowEl = element?.closest<HTMLElement>("[data-row-id][data-pane]");
      if (rowEl && doc) {
        const paneId = rowEl.dataset.pane;
        const targetId = rowEl.dataset.rowId;
        if ((paneId === "left" || paneId === "right") && targetId) {
          const node = doc.nodes[targetId];
          if (node) {
            const rect = rowEl.getBoundingClientRect();
            const zone = zoneForRow(clientY, rect, node.kind);
            target = { paneId, rowId: targetId, zone };
            resolved = resolveDrop(mode, current.payloadIds, { zone, targetId }, doc);

            const collapsedFolder =
              node.kind === "folder" &&
              node.children.length > 0 &&
              !store.getState().view.panes[paneId].expanded.has(targetId);
            if (resolved.ok && zone === "into" && collapsedFolder) {
              const key = `${paneId}:${targetId}`;
              if (hoverKeyRef.current !== key) {
                clearHover();
                hoverKeyRef.current = key;
                hover = { paneId, rowId: targetId };
                hoverTimerRef.current = window.setTimeout(() => {
                  hoverTimerRef.current = null;
                  if (hoverKeyRef.current !== key) return;
                  const active = dragRef.current;
                  if (!active) return;
                  const currentState = store.getState();
                  const currentDoc = currentState.history?.present;
                  const currentNode = currentDoc?.nodes[targetId];
                  if (
                    !currentNode ||
                    currentNode.kind !== "folder" ||
                    currentNode.children.length === 0 ||
                    currentState.view.panes[paneId].expanded.has(targetId)
                  ) {
                    return;
                  }
                  currentState.toggleExpanded(paneId, targetId);
                  hoverKeyRef.current = null;
                  if (dragRef.current) {
                    commitDrag({ ...dragRef.current, hover: null });
                  }
                }, HOVER_EXPAND_MS);
              } else {
                hover = current.hover;
              }
            } else {
              clearHover();
            }
          }
        }
      }

      if (!target) clearHover();

      if (!target) {
        setBodyDragCursor("grabbing");
      } else if (resolved && !resolved.ok) {
        setBodyDragCursor("not-allowed");
      } else if (mode === "copy") {
        setBodyDragCursor("copy");
      } else {
        setBodyDragCursor("grabbing");
      }

      commitDrag({
        ...current,
        pointer: { x: clientX, y: clientY },
        mode,
        target,
        resolved,
        hover,
      });
    },
    [clearHover, commitDrag, isMac, setBodyDragCursor, store],
  );

  const startAutoScrollLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    const step = () => {
      const active = dragRef.current;
      const dir = autoScrollDirRef.current;
      const pane = autoScrollPaneRef.current;
      if (!active || dir === 0 || !pane) {
        rafRef.current = null;
        return;
      }
      const el = document.querySelector<HTMLElement>(`[data-testid="pane-scroll-${pane}"]`);
      if (el) {
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        const next = Math.max(
          0,
          Math.min(maxScroll, el.scrollTop + dir * AUTO_SCROLL_STEP_PX),
        );
        if (next !== el.scrollTop) {
          el.scrollTop = next;
          evaluateAt(active.pointer.x, active.pointer.y);
        }
      }
      rafRef.current = scheduleFrame(step);
    };
    rafRef.current = scheduleFrame(step);
  }, [evaluateAt]);

  const updateAutoScroll = useCallback(
    (clientX: number, clientY: number) => {
      let dir: -1 | 0 | 1 = 0;
      let pane: PaneId | null = null;
      for (const candidate of ["left", "right"] as const) {
        const el = document.querySelector<HTMLElement>(
          `[data-testid="pane-scroll-${candidate}"]`,
        );
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.height <= 0) continue;
        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          if (clientY - rect.top < AUTO_SCROLL_EDGE_PX) {
            dir = -1;
            pane = candidate;
            break;
          }
          if (rect.bottom - clientY < AUTO_SCROLL_EDGE_PX) {
            dir = 1;
            pane = candidate;
            break;
          }
        }
      }
      if (dir !== autoScrollDirRef.current || pane !== autoScrollPaneRef.current) {
        autoScrollDirRef.current = dir;
        autoScrollPaneRef.current = pane;
        if (dir !== 0) startAutoScrollLoop();
        else stopAutoScroll();
      }
    },
    [startAutoScrollLoop, stopAutoScroll],
  );

  const cancelDrag = useCallback(
    (message?: string) => {
      const hadPressOrDrag = Boolean(pressRef.current || dragRef.current);
      pressRef.current = null;
      clearHover();
      stopAutoScroll();
      commitDrag(null);
      restoreBodyStyles();
      if (hadPressOrDrag && message) {
        store.getState().setStatus(message);
      }
    },
    [clearHover, commitDrag, restoreBodyStyles, stopAutoScroll, store],
  );

  const beginPress = useCallback(
    (input: BeginPressInput) => {
      const state = store.getState();
      const doc = state.history?.present;
      if (!doc || state.repair) return;
      if (isLockedForMutation(doc, input.rowId)) return;
      const pointerId = Number.isFinite(input.pointerId) ? input.pointerId : 0;
      const startX = Number.isFinite(input.clientX) ? input.clientX : 0;
      const startY = Number.isFinite(input.clientY) ? input.clientY : 0;
      pressRef.current = {
        pointerId,
        paneId: input.paneId,
        rowId: input.rowId,
        wasSelected: input.wasSelected,
        beforeSelection: [...input.beforeSelection],
        startX,
        startY,
        sourceTitle: input.sourceTitle,
        deferCollapseOnPointerUp: input.deferCollapseOnPointerUp,
        deferToggleOnPointerUp: input.deferToggleOnPointerUp,
      };
      modsRef.current = {
        ctrl: input.ctrlKey,
        meta: input.metaKey,
        alt: input.altKey,
        shift: input.shiftKey,
      };
      if (dragRef.current) {
        clearHover();
        stopAutoScroll();
        commitDrag(null);
        restoreBodyStyles();
      }
    },
    [clearHover, commitDrag, restoreBodyStyles, stopAutoScroll, store],
  );

  const apiValue = useMemo<TreeDndApi>(() => ({ beginPress }), [beginPress]);

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const active = dragRef.current;
      const press = pressRef.current;
      if (!active && !press) return;
      const sessionPointerId = active?.pointerId ?? press?.pointerId;
      if (event.pointerId !== sessionPointerId) return;
      const clientX = Number.isFinite(event.clientX) ? event.clientX : 0;
      const clientY = Number.isFinite(event.clientY) ? event.clientY : 0;
      modsRef.current = {
        ctrl: event.ctrlKey,
        meta: event.metaKey,
        alt: event.altKey,
        shift: event.shiftKey,
      };
      if (!active && press) {
        const distance = Math.hypot(clientX - press.startX, clientY - press.startY);
        if (distance <= DRAG_THRESHOLD_PX) return;
        const payloadIds = store
          .getState()
          .prepareDragSelection(
            press.paneId,
            press.rowId,
            press.wasSelected,
            press.beforeSelection,
          );
        pressRef.current = null;
        if (payloadIds.length === 0) return;
        previousBodyUserSelect.current = document.body.style.userSelect;
        document.body.style.userSelect = "none";
        setBodyDragCursor("grabbing");
        const dragSession: ActiveDrag = {
          pointerId: press.pointerId,
          sourcePane: press.paneId,
          sourceRowId: press.rowId,
          sourceTitle: press.sourceTitle,
          payloadIds,
          pointer: { x: clientX, y: clientY },
          mode: isCopyModifierState(modsRef.current, isMac) ? "copy" : "move",
          target: null,
          resolved: null,
          hover: null,
        };
        commitDrag(dragSession);
        evaluateAt(clientX, clientY);
        updateAutoScroll(clientX, clientY);
        return;
      }
      if (active) {
        updateAutoScroll(clientX, clientY);
        evaluateAt(clientX, clientY);
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      const active = dragRef.current;
      if (!active) {
        const press = pressRef.current;
        if (press && event.pointerId === press.pointerId) {
          pressRef.current = null;
          if (press.deferToggleOnPointerUp) {
            store.getState().selectRow(press.paneId, press.rowId, { toggle: true });
          } else if (press.deferCollapseOnPointerUp) {
            store.getState().selectRow(press.paneId, press.rowId);
          }
        }
        return;
      }
      if (event.pointerId !== active.pointerId) return;
      modsRef.current = {
        ctrl: event.ctrlKey,
        meta: event.metaKey,
        alt: event.altKey,
        shift: event.shiftKey,
      };
      evaluateAt(event.clientX, event.clientY);
      const final = dragRef.current;
      if (!final) return;
      const target = final.target;
      const resolved = final.resolved;
      pressRef.current = null;
      clearHover();
      stopAutoScroll();
      commitDrag(null);
      restoreBodyStyles();
      if (target && resolved) {
        if (resolved.ok) {
          store
            .getState()
            .dropNodes(final.mode, final.payloadIds, final.sourcePane, target.paneId, {
              zone: target.zone,
              targetId: target.rowId,
            });
        } else {
          store.getState().setStatus(`Drop rejected: ${resolved.error}`, "error");
        }
      }
    };

    const onPointerCancel = (event: PointerEvent) => {
      const active = dragRef.current;
      const press = pressRef.current;
      const pointerId = active?.pointerId ?? press?.pointerId;
      if (pointerId !== undefined && event.pointerId !== pointerId) return;
      cancelDrag();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (!dragRef.current && !pressRef.current) return;
      if (event.key === "Escape") {
        if (dragRef.current) {
          event.preventDefault();
          event.stopPropagation();
          cancelDrag("Drag cancelled");
        } else {
          pressRef.current = null;
        }
        return;
      }
      const isModifier =
        event.key === "Control" ||
        event.key === "Alt" ||
        event.key === "Meta" ||
        event.key === "Shift";
      if (isModifier) {
        modsRef.current = {
          ctrl: event.ctrlKey,
          meta: event.metaKey,
          alt: event.altKey,
          shift: event.shiftKey,
        };
        if (dragRef.current) {
          const pointer = dragRef.current.pointer;
          evaluateAt(pointer.x, pointer.y);
        }
        return;
      }
      if (dragRef.current) {
        // Suppress tree/global shortcuts while a drag is active.
        event.preventDefault();
        event.stopPropagation();
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (!dragRef.current && !pressRef.current) return;
      modsRef.current = {
        ctrl: event.ctrlKey,
        meta: event.metaKey,
        alt: event.altKey,
        shift: event.shiftKey,
      };
      if (dragRef.current) {
        const pointer = dragRef.current.pointer;
        evaluateAt(pointer.x, pointer.y);
      }
    };

    const onBlur = () => {
      if (dragRef.current || pressRef.current) cancelDrag();
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
      pressRef.current = null;
      dragRef.current = null;
      if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
      if (rafRef.current !== null) cancelFrame(rafRef.current);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [
    cancelDrag,
    clearHover,
    commitDrag,
    evaluateAt,
    isMac,
    restoreBodyStyles,
    setBodyDragCursor,
    stopAutoScroll,
    store,
    updateAutoScroll,
  ]);

  const payloadIds = drag?.payloadIds ?? EMPTY_PAYLOAD;
  const indicatorTarget = drag?.resolved?.ok ? drag.target : null;
  const viewValue = useMemo<TreeDndView>(
    () => ({
      active: drag !== null,
      payloadIds,
      dropIndicator: indicatorTarget
        ? {
            paneId: indicatorTarget.paneId,
            rowId: indicatorTarget.rowId,
            zone: indicatorTarget.zone,
          }
        : null,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      drag !== null,
      payloadIds,
      indicatorTarget?.paneId,
      indicatorTarget?.rowId,
      indicatorTarget?.zone,
    ],
  );

  const reason =
    drag?.resolved && !drag.resolved.ok && /empty|read-only|locked/i.test(drag.resolved.error)
      ? drag.resolved.error
      : null;

  return (
    <TreeDndApiContext.Provider value={apiValue}>
      <TreeDndViewContext.Provider value={viewValue}>
        {children}
        {drag && (
          <div
            className="dnd-drag-preview"
            data-testid="dnd-drag-preview"
            data-mode={drag.mode}
            data-count={drag.payloadIds.length}
            style={{ left: `${drag.pointer.x + 12}px`, top: `${drag.pointer.y + 14}px` }}
          >
            <span className="dnd-drag-title">{drag.sourceTitle}</span>
            <span className="dnd-badge">{drag.mode === "copy" ? "Copy" : "Move"}</span>
            <span className="dnd-badge">
              {drag.payloadIds.length} {drag.payloadIds.length === 1 ? "item" : "items"}
            </span>
            {reason && <span className="dnd-reason">{reason}</span>}
          </div>
        )}
      </TreeDndViewContext.Provider>
    </TreeDndApiContext.Provider>
  );
}
