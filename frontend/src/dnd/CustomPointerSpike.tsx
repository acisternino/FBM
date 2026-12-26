import { useCallback, useEffect, useRef, useState } from "react";
import {
  applySpikeDrop,
  createInitialSpikeDoc,
  flattenSpikeRows,
  resolveSpikeDrop,
  type DragMode,
  type DropZone,
  type PaneId,
  type SpikeDoc,
  type SpikeDrop,
} from "./spikeModel";

interface PaneView {
  expanded: Set<string>;
  selected: string[];
}

interface DragState {
  payloadIds: string[];
  sourcePane: PaneId;
  sourceId: string;
  pointer: { x: number; y: number };
  start: { x: number; y: number };
  active: boolean;
  mode: DragMode;
  drop: SpikeDrop | null;
  hover: { pane: PaneId; rowId: string; title: string } | null;
}

const PANES: PaneId[] = ["left", "right"];

function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/i.test(`${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`);
}

function isCopyModifier(mods: { ctrl: boolean; alt: boolean }): boolean {
  return isMacPlatform() ? mods.alt : mods.ctrl;
}

function isCopyModifierEvent(e: { ctrlKey: boolean; altKey: boolean }): boolean {
  return isCopyModifier({ ctrl: e.ctrlKey, alt: e.altKey });
}

function zoneForRow(clientY: number, rect: DOMRect, kind: string): DropZone {
  const ratio = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
  if (kind === "folder") {
    if (ratio < 0.3) return "before";
    if (ratio > 0.7) return "after";
    return "into";
  }
  return ratio < 0.5 ? "before" : "after";
}

export function CustomPointerSpike() {
  const [doc, setDoc] = useState<SpikeDoc>(() => createInitialSpikeDoc());
  const [panes, setPanes] = useState<Record<PaneId, PaneView>>(() => ({
    left: { expanded: new Set(["menu"]), selected: [] },
    right: { expanded: new Set(["menu"]), selected: [] },
  }));
  const [activePane, setActivePane] = useState<PaneId>("left");
  const [drag, setDrag] = useState<DragState | null>(null);
  const [status, setStatus] = useState(
    "Drag a non-built-in row. Hold Ctrl (Option on macOS) while dragging to copy.",
  );
  const [events, setEvents] = useState<string[]>([]);
  const [autoScrollDir, setAutoScrollDir] = useState<-1 | 0 | 1>(0);

  const docRef = useRef(doc);
  docRef.current = doc;
  const panesRef = useRef(panes);
  panesRef.current = panes;

  const dragRef = useRef<DragState | null>(null);
  const modsRef = useRef({ ctrl: false, alt: false });
  const hoverKeyRef = useRef<string | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const autoScrollDirRef = useRef<-1 | 0 | 1>(0);
  const autoScrollPaneRef = useRef<PaneId | null>(null);
  const rafRef = useRef<number | null>(null);
  const paneScrollRefs = useRef<Record<PaneId, HTMLDivElement | null>>({ left: null, right: null });
  const logEventRef = useRef<(message: string) => void>(() => {});

  const logEvent = useCallback((message: string) => {
    setStatus(message);
    setEvents((prev) => [message, ...prev].slice(0, 8));
  }, []);
  logEventRef.current = logEvent;

  const commitDrag = useCallback((next: DragState | null) => {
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
    setAutoScrollDir(0);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const cleanupDrag = useCallback(() => {
    clearHover();
    stopAutoScroll();
    if (typeof document !== "undefined") {
      document.body.style.cursor = "";
    }
    commitDrag(null);
  }, [clearHover, stopAutoScroll, commitDrag]);

  const evaluateDragAt = useCallback(
    (clientX: number, clientY: number, activeOverride?: boolean) => {
      const current = dragRef.current;
      if (!current) return;
      const active = activeOverride ?? current.active;
      if (!active) return;

      const mode: DragMode = isCopyModifier(modsRef.current) ? "copy" : "move";
      const targetEl = document
        .elementFromPoint(clientX, clientY)
        ?.closest<HTMLElement>("[data-spike-row]");

      let drop: SpikeDrop | null = null;
      let hover: DragState["hover"] = null;

      if (targetEl) {
        const pane = targetEl.dataset.pane as PaneId | undefined;
        const targetId = targetEl.dataset.spikeRow;
        if (pane && targetId) {
          const targetNode = docRef.current[targetId];
          if (targetNode) {
            const rect = targetEl.getBoundingClientRect();
            const zone = zoneForRow(clientY, rect, targetNode.kind);
            drop = resolveSpikeDrop(docRef.current, current.payloadIds, pane, targetId, zone, mode);

            const collapsedFolder =
              targetNode.kind === "folder" &&
              targetNode.children.length > 0 &&
              !panesRef.current[pane].expanded.has(targetId);
            if (drop.valid && zone === "into" && collapsedFolder) {
              const key = `${pane}:${targetId}`;
              if (hoverKeyRef.current !== key) {
                clearHover();
                hoverKeyRef.current = key;
                const startedAt = performance.now();
                const hoveredTitle = targetNode.title || targetId;
                hover = { pane, rowId: targetId, title: hoveredTitle };
                logEventRef.current(
                  `Hovering collapsed folder "${hoveredTitle}" — expanding after 500 ms`,
                );
                hoverTimerRef.current = window.setTimeout(() => {
                  hoverTimerRef.current = null;
                  if (hoverKeyRef.current !== key) return;
                  const activeDrag = dragRef.current;
                  if (!activeDrag?.active) return;
                  const elapsed = Math.round(performance.now() - startedAt);
                  setPanes((prev) => {
                    const expanded = new Set(prev[pane].expanded);
                    expanded.add(targetId);
                    return { ...prev, [pane]: { ...prev[pane], expanded } };
                  });
                  logEventRef.current(
                    `Hover-expanded "${hoveredTitle}" after ${elapsed} ms (500 ms threshold)`,
                  );
                  if (dragRef.current) {
                    commitDrag({ ...dragRef.current, hover: null });
                  }
                }, 500);
              } else {
                hover = current.hover;
              }
            } else {
              clearHover();
            }
          }
        }
      } else {
        clearHover();
      }

      if (!drop) clearHover();

      document.body.style.cursor = drop
        ? drop.valid
          ? mode === "copy"
            ? "copy"
            : "grabbing"
          : "not-allowed"
        : "grabbing";

      const next: DragState = {
        ...current,
        active: true,
        mode,
        pointer: { x: clientX, y: clientY },
        drop,
        hover,
      };
      commitDrag(next);
    },
    [clearHover, commitDrag],
  );

  const startAutoScrollLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    const step = () => {
      const dir = autoScrollDirRef.current;
      const pane = autoScrollPaneRef.current;
      const current = dragRef.current;
      if (!current?.active || dir === 0 || !pane) {
        rafRef.current = null;
        return;
      }
      const el = paneScrollRefs.current[pane];
      if (el) {
        const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
        const nextTop = Math.max(0, Math.min(maxTop, el.scrollTop + dir * 8));
        if (nextTop !== el.scrollTop) {
          el.scrollTop = nextTop;
          evaluateDragAt(current.pointer.x, current.pointer.y, true);
        }
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  }, [evaluateDragAt]);

  const updateAutoScroll = useCallback(
    (clientX: number, clientY: number) => {
      let dir: -1 | 0 | 1 = 0;
      let pane: PaneId | null = null;
      for (const p of PANES) {
        const el = paneScrollRefs.current[p];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
          if (clientY - rect.top < 28) {
            dir = -1;
            pane = p;
            break;
          }
          if (rect.bottom - clientY < 28) {
            dir = 1;
            pane = p;
            break;
          }
        }
      }
      if (dir !== autoScrollDirRef.current || pane !== autoScrollPaneRef.current) {
        autoScrollDirRef.current = dir;
        autoScrollPaneRef.current = pane;
        setAutoScrollDir(dir);
        if (dir !== 0) {
          logEventRef.current(`Auto-scroll ${dir < 0 ? "up" : "down"} active near ${pane} pane edge`);
        }
      }
      if (dir !== 0) startAutoScrollLoop();
      else if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    },
    [startAutoScrollLoop],
  );

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const current = dragRef.current;
      if (!current) return;
      modsRef.current = { ctrl: e.ctrlKey, alt: e.altKey };
      const distance = Math.hypot(e.clientX - current.start.x, e.clientY - current.start.y);
      if (!current.active && distance <= 4) return;
      if (!current.active) {
        document.body.style.cursor = "grabbing";
        const node = docRef.current[current.sourceId];
        logEventRef.current(`Drag started: "${node?.title ?? current.sourceId}"`);
      }
      updateAutoScroll(e.clientX, e.clientY);
      evaluateDragAt(e.clientX, e.clientY, true);
    };

    const onPointerUp = (e: PointerEvent) => {
      const current = dragRef.current;
      if (!current) return;
      modsRef.current = { ctrl: e.ctrlKey, alt: e.altKey };
      if (current.active) {
        // Re-evaluate at the release point so the applied drop matches the indicator.
        evaluateDragAt(e.clientX, e.clientY, true);
        const finalDrag = dragRef.current;
        const drop = finalDrag?.drop ?? null;
        if (finalDrag && drop?.valid) {
          const result = applySpikeDrop(docRef.current, drop);
          docRef.current = result.doc;
          setDoc(result.doc);
          const sourcePane = finalDrag.sourcePane;
          setPanes((prev) => {
            const expanded = new Set(prev[drop.targetPane].expanded);
            if (result.doc[drop.parentId]?.kind === "folder") expanded.add(drop.parentId);
            const next: Record<PaneId, PaneView> = {
              ...prev,
              [drop.targetPane]: { expanded, selected: result.insertedIds },
            };
            if (drop.mode === "move" && sourcePane !== drop.targetPane) {
              const movedSet = new Set(finalDrag.payloadIds);
              next[sourcePane] = {
                ...prev[sourcePane],
                selected: prev[sourcePane].selected.filter((id) => !movedSet.has(id)),
              };
            }
            return next;
          });
          setActivePane(drop.targetPane);
          const parentTitle = result.doc[drop.parentId]?.title || drop.parentId;
          const verb = drop.mode === "copy" ? "Copied" : "Moved";
          const count = result.insertedIds.length;
          logEventRef.current(
            `${verb} ${count} item${count === 1 ? "" : "s"} (${drop.mode}, ${drop.zone}) → "${parentTitle}"`,
          );
        } else if (drop?.reason) {
          logEventRef.current(`Drop rejected: ${drop.reason}`);
        } else {
          logEventRef.current("Drop rejected: no drop target");
        }
      }
      cleanupDrag();
    };

    const onPointerCancel = () => {
      if (!dragRef.current) return;
      logEventRef.current("Drag cancelled (pointer cancel)");
      cleanupDrag();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!dragRef.current) return;
      if (e.key === "Escape") {
        e.preventDefault();
        logEventRef.current("Drag cancelled (Esc)");
        cleanupDrag();
        return;
      }
      const changed = modsRef.current.ctrl !== e.ctrlKey || modsRef.current.alt !== e.altKey;
      modsRef.current = { ctrl: e.ctrlKey, alt: e.altKey };
      if (dragRef.current.active && (changed || e.key === "Control" || e.key === "Alt")) {
        const p = dragRef.current.pointer;
        evaluateDragAt(p.x, p.y, true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!dragRef.current) return;
      modsRef.current = { ctrl: e.ctrlKey, alt: e.altKey };
      if (dragRef.current.active) {
        const p = dragRef.current.pointer;
        evaluateDragAt(p.x, p.y, true);
      }
    };

    const onBlur = () => {
      if (!dragRef.current) return;
      logEventRef.current("Drag cancelled (window lost focus)");
      cleanupDrag();
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      document.body.style.cursor = "";
    };
  }, [cleanupDrag, evaluateDragAt, updateAutoScroll]);

  const handleRowPointerDown = (e: React.PointerEvent<HTMLDivElement>, pane: PaneId, rowId: string) => {
    if (e.button !== 0) return;
    const node = docRef.current[rowId];
    if (!node) return;
    setActivePane(pane);
    setPanes((prev) => ({
      ...prev,
      [pane]: { ...prev[pane], selected: [rowId] },
    }));
    if (node.locked) {
      logEventRef.current(`Selected built-in root "${node.title}" (not draggable)`);
      return;
    }
    e.preventDefault();
    modsRef.current = { ctrl: e.ctrlKey, alt: e.altKey };
    commitDrag({
      payloadIds: [rowId],
      sourcePane: pane,
      sourceId: rowId,
      pointer: { x: e.clientX, y: e.clientY },
      start: { x: e.clientX, y: e.clientY },
      active: false,
      mode: isCopyModifierEvent(e) ? "copy" : "move",
      drop: null,
      hover: null,
    });
  };

  const toggleExpanded = (pane: PaneId, rowId: string) => {
    setPanes((prev) => {
      const expanded = new Set(prev[pane].expanded);
      if (expanded.has(rowId)) expanded.delete(rowId);
      else expanded.add(rowId);
      return { ...prev, [pane]: { ...prev[pane], expanded } };
    });
  };

  return (
    <div className="spike-custom" data-testid="spike-custom">
      <div className="spike-hud" aria-live="polite">
        <span data-testid="spike-drag-state">
          {drag?.active ? `${drag.mode} · ${drag.payloadIds.length} item` : "idle"}
        </span>
        <span data-testid="spike-drop-state">
          {drag?.drop
            ? drag.drop.valid
              ? `valid: ${drag.drop.zone} on ${drag.drop.targetId} → parent ${drag.drop.parentId}`
              : `invalid: ${drag.drop.reason ?? "rejected"}`
            : ""}
        </span>
        <span data-testid="auto-scroll-indicator">
          {autoScrollDir !== 0 ? `Auto-scroll ${autoScrollDir < 0 ? "up" : "down"}` : ""}
        </span>
        <span data-testid="spike-hover">
          {drag?.hover ? `Hover-expand pending: ${drag.hover.title}` : ""}
        </span>
        <span data-testid="spike-active-pane">Active pane: {activePane}</span>
      </div>

      <div className="spike-panes">
        {PANES.map((pane) => {
          const rows = flattenSpikeRows(doc, panes[pane].expanded);
          return (
            <div
              key={pane}
              className={`spike-pane ${activePane === pane ? "active" : ""}`}
              data-pane-container={pane}
            >
              <div className="spike-pane-header">
                {pane === "left" ? "Left pane" : "Right pane"} · {rows.length} visible rows
              </div>
              <div
                className="spike-scroll"
                data-testid={`pane-${pane}`}
                ref={(el) => {
                  paneScrollRefs.current[pane] = el;
                }}
              >
                {rows.map(({ id, depth }) => {
                  const node = doc[id];
                  const expanded = panes[pane].expanded.has(id);
                  const selected = panes[pane].selected.includes(id);
                  const drop =
                    drag?.active && drag.drop?.targetPane === pane && drag.drop.targetId === id
                      ? drag.drop
                      : null;
                  const classes = ["spike-row"];
                  if (activePane === pane) classes.push("in-active-pane");
                  if (selected) classes.push("selected");
                  if (node.locked) classes.push("locked");
                  if (node.kind === "separator") classes.push("separator");
                  if (drop) {
                    if (!drop.valid) classes.push("drop-invalid");
                    else if (drop.zone === "before") classes.push("drop-before");
                    else if (drop.zone === "after") classes.push("drop-after");
                    else classes.push("drop-into");
                  }
                  return (
                    <div
                      key={id}
                      className={classes.join(" ")}
                      data-spike-row={id}
                      data-pane={pane}
                      data-kind={node.kind}
                      data-locked={node.locked ? "true" : undefined}
                      data-selected={selected ? "true" : undefined}
                      data-drag-source={drag?.sourceId === id ? "true" : undefined}
                      data-drop-zone={drop?.zone}
                      data-drop-valid={drop ? String(drop.valid) : undefined}
                      style={{ paddingLeft: `${8 + depth * 16}px` }}
                      onPointerDown={(e) => handleRowPointerDown(e, pane, id)}
                      onDoubleClick={() => {
                        if (node.kind === "folder" && node.children.length > 0) toggleExpanded(pane, id);
                      }}
                    >
                      <button
                        type="button"
                        className="spike-chevron"
                        aria-label={`Toggle ${node.title || id}`}
                        tabIndex={-1}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (node.kind === "folder" && node.children.length > 0) {
                            toggleExpanded(pane, id);
                          }
                        }}
                      >
                        {node.kind === "folder"
                          ? node.children.length > 0
                            ? expanded
                              ? "▾"
                              : "▸"
                            : " "
                          : node.kind === "separator"
                            ? "—"
                            : "•"}
                      </button>
                      <span className="spike-title">
                        {node.title || (node.kind === "separator" ? "Separator" : "(untitled)")}
                      </span>
                      {node.locked && <span className="spike-badge">locked</span>}
                      {node.kind === "folder" && (
                        <span className="spike-count">{node.children.length}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {drag?.active && (
        <div
          className="spike-drag-preview"
          data-testid="dnd-preview"
          data-mode={drag.mode}
          style={{ left: `${drag.pointer.x + 12}px`, top: `${drag.pointer.y + 14}px` }}
        >
          <span>{doc[drag.sourceId]?.title || drag.sourceId}</span>
          <span className="spike-badge">{drag.mode === "copy" ? "Copy" : "Move"}</span>
          <span className="spike-badge">{drag.payloadIds.length} item</span>
        </div>
      )}

      <div className="spike-status" role="status" data-testid="spike-status">
        {status}
      </div>
      <ol className="spike-log" data-testid="spike-log">
        {events.map((event, index) => (
          <li key={`${index}-${event}`}>{event}</li>
        ))}
      </ol>
    </div>
  );
}
