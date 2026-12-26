import { useEffect, useMemo, useRef, useState } from "react";
import type { PaneId } from "../model/store";
import { rowHeightForFontSize } from "../model/preferences";
import { getCutNodeIds } from "../model/clipboard";
import { getVisibleRowEntries } from "../model/selection";
import { isMacPlatform } from "../keys/platform";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";
import { useTreeDndView } from "../dnd/TreeDndContext";
import { TreeRow } from "./TreeRow";
import { isVirtualizationEnabled } from "./virtualization";

export function Pane({ paneId }: { paneId: PaneId }) {
  const store = useAppStoreApi();
  const doc = useAppStore((s) => s.history?.present ?? null);
  const paneState = useAppStore((s) => s.view.panes[paneId]);
  const activePane = useAppStore((s) => s.view.activePane);
  const focusTreeRequest = useAppStore((s) => s.focusTreeRequest);
  const clipboard = useAppStore((s) => s.clipboard);
  const contextMenu = useAppStore((s) => s.contextMenu);
  const fontSize = useAppStore((s) => s.preferences.appearance.fontSize);
  const dnd = useTreeDndView();
  const isMac = useMemo(() => isMacPlatform(), []);

  const isActive = activePane === paneId;
  const treeRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastFocusRequest = useRef(0);
  const scrollRaf = useRef<number | null>(null);

  const rows = useMemo(
    () => (doc ? getVisibleRowEntries(doc, paneState.expanded) : []),
    [doc, paneState.expanded],
  );

  const cutSet = useMemo(() => new Set(getCutNodeIds(clipboard)), [clipboard]);
  const selectionSet = useMemo(() => new Set(paneState.selection), [paneState.selection]);
  const dragPayloadSet = useMemo(
    () => (dnd.active ? new Set(dnd.payloadIds) : new Set<string>()),
    [dnd.active, dnd.payloadIds],
  );
  const paneDropIndicator =
    dnd.dropIndicator && dnd.dropIndicator.paneId === paneId ? dnd.dropIndicator : null;

  // Fixed-row-height virtualized window (enabled after the Milestone 3
  // 20k-node benchmark showed the non-virtualized 2-pane DOM was too heavy).
  // Row height follows the UI font-size preference and must match CSS
  // --row-height (both derive from rowHeightForFontSize).
  const rowHeight = rowHeightForFontSize(fontSize);
  const OVERSCAN = 10;
  const [viewport, setViewport] = useState({ scrollTop: 0, height: 600 });
  const virtualization = isVirtualizationEnabled();
  const startIndex = virtualization
    ? Math.min(
        rows.length,
        Math.max(0, Math.floor(viewport.scrollTop / rowHeight) - OVERSCAN),
      )
    : 0;
  const endIndex = virtualization
    ? Math.min(
        rows.length,
        Math.ceil((viewport.scrollTop + viewport.height) / rowHeight) + OVERSCAN,
      )
    : rows.length;
  const renderedRows = rows.slice(startIndex, endIndex);
  const topSpacerHeight = startIndex * rowHeight;
  const bottomSpacerHeight = (rows.length - endIndex) * rowHeight;
  const renderedCursorId = renderedRows.some((row) => row.id === paneState.cursorId)
    ? paneState.cursorId
    : null;

  useEffect(() => {
    if (!doc) return;
    if (focusTreeRequest === lastFocusRequest.current) return;
    lastFocusRequest.current = focusTreeRequest;
    if (isActive) treeRef.current?.focus({ preventScroll: true });
  }, [focusTreeRequest, isActive, doc]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !paneState.cursorId) return;
    const cursorIndex = rows.findIndex((row) => row.id === paneState.cursorId);
    if (cursorIndex < 0) return;
    const top = cursorIndex * rowHeight;
    const bottom = top + rowHeight;
    const height = viewport.height || container.clientHeight || 600;
    let nextScroll = container.scrollTop;
    if (top < nextScroll) nextScroll = top;
    else if (bottom > nextScroll + height) nextScroll = bottom - height;
    if (nextScroll !== container.scrollTop) {
      container.scrollTop = nextScroll;
      setViewport((prev) => ({ ...prev, scrollTop: nextScroll }));
    }
  }, [paneState.cursorId, rows, viewport.height, rowHeight]);

  useEffect(() => {
    const container = scrollRef.current;
    if (container) {
      container.scrollTop = paneState.scrollTop;
      setViewport((prev) => ({ ...prev, scrollTop: paneState.scrollTop }));
    }
    // Restore pane's recorded scroll position when the document changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.filePath, doc?.rootId]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const updateHeight = () => {
      const measured = container.clientHeight > 0 ? container.clientHeight : 600;
      setViewport((prev) =>
        prev.height === measured ? prev : { ...prev, height: measured },
      );
      setViewport((prev) =>
        prev.scrollTop === container.scrollTop
          ? prev
          : { ...prev, scrollTop: container.scrollTop },
      );
    };
    updateHeight();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateHeight);
      observer.observe(container);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", updateHeight);
    return () => window.removeEventListener("resize", updateHeight);
  }, [doc]);

  useEffect(() => {
    return () => {
      if (scrollRaf.current !== null) {
        if (typeof window.cancelAnimationFrame === "function") {
          window.cancelAnimationFrame(scrollRaf.current);
        } else {
          window.clearTimeout(scrollRaf.current);
        }
      }
    };
  }, []);

  const handleScroll = () => {
    const container = scrollRef.current;
    if (!container) return;
    const nextScrollTop = container.scrollTop;
    const nextHeight = container.clientHeight > 0 ? container.clientHeight : 600;
    setViewport((prev) =>
      prev.scrollTop === nextScrollTop && prev.height === nextHeight
        ? prev
        : { scrollTop: nextScrollTop, height: nextHeight },
    );
    if (scrollRaf.current !== null) return;
    const run = () => {
      scrollRaf.current = null;
      const value = scrollRef.current?.scrollTop ?? 0;
      store.getState().setPaneScrollTop(paneId, value);
    };
    scrollRaf.current =
      typeof window.requestAnimationFrame === "function"
        ? window.requestAnimationFrame(run)
        : window.setTimeout(run, 0);
  };

  return (
    <section
      className={`pane pane-${paneId} ${isActive ? "active" : ""}`}
      data-testid={`pane-${paneId}`}
      data-active={isActive ? "true" : undefined}
      aria-label={`${paneId === "left" ? "Left" : "Right"} pane`}
    >
      {!doc ? (
        <div className="pane-empty" data-testid={`pane-empty-${paneId}`}>
          Open a Firefox bookmarks backup (.json) to get started.
        </div>
      ) : (
        <div
          className="tree-scroll"
          data-testid={`pane-scroll-${paneId}`}
          ref={scrollRef}
          onScroll={handleScroll}
        >
          <div
            className="tree"
            role="tree"
            aria-label={`${paneId === "left" ? "Left" : "Right"} tree`}
            aria-multiselectable="true"
            aria-activedescendant={
              renderedCursorId ? `tree-row-${paneId}-${renderedCursorId}` : undefined
            }
            data-pane-tree={paneId}
            tabIndex={0}
            ref={treeRef}
          >
            {topSpacerHeight > 0 && (
              <div className="tree-spacer" style={{ height: `${topSpacerHeight}px` }} aria-hidden="true" />
            )}
            {renderedRows.map(({ id, depth }) => {
              const node = doc.nodes[id];
              if (!node) return null;
              return (
                <TreeRow
                  key={id}
                  paneId={paneId}
                  node={node}
                  depth={depth}
                  expanded={paneState.expanded.has(id)}
                  selected={selectionSet.has(id)}
                  cursor={paneState.cursorId === id}
                  cut={cutSet.has(id)}
                  dragging={dragPayloadSet.has(id)}
                  dropZone={
                    paneDropIndicator?.rowId === id ? paneDropIndicator.zone : null
                  }
                  contextTarget={
                    contextMenu?.paneId === paneId && contextMenu.targetId === id
                  }
                  isMac={isMac}
                />
              );
            })}
            {bottomSpacerHeight > 0 && (
              <div
                className="tree-spacer"
                style={{ height: `${bottomSpacerHeight}px` }}
                aria-hidden="true"
              />
            )}
          </div>
        </div>
      )}
    </section>
  );
}
