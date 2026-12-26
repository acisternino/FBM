import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  clampInspectorWidth,
  INSPECTOR_MAX_WIDTH,
  inspectorMaxWidthForWorkspace,
} from "../model/layout";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";
import { Inspector } from "./Inspector";
import { InspectorResizer } from "./InspectorResizer";
import { Pane } from "./Pane";
import { Splitter } from "./Splitter";
import { RepairPanel } from "./RepairPanel";

export function Workspace() {
  const store = useAppStoreApi();
  const splitRatio = useAppStore((s) => s.splitRatio);
  const repair = useAppStore((s) => s.repair);
  const hasDoc = useAppStore((s) => Boolean(s.history));
  const inspectorOpen = useAppStore((s) => s.inspectorOpen);
  const preferredInspectorWidth = useAppStore((s) => s.inspectorWidth);
  const workspaceRef = useRef<HTMLElement | null>(null);
  const [workspaceWidth, setWorkspaceWidth] = useState(0);

  useEffect(() => {
    const el = workspaceRef.current;
    if (!el) return;
    const update = () => {
      const width = el.getBoundingClientRect().width;
      setWorkspaceWidth((prev) => (prev === width ? prev : width));
    };
    update();
    window.addEventListener("resize", update);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => update());
      observer.observe(el);
    }
    return () => {
      window.removeEventListener("resize", update);
      observer?.disconnect();
    };
  }, []);

  const inspectorMaxWidth =
    workspaceWidth > 0
      ? inspectorMaxWidthForWorkspace(workspaceWidth)
      : INSPECTOR_MAX_WIDTH;
  const inspectorWidth = useMemo(
    () => clampInspectorWidth(preferredInspectorWidth, workspaceWidth),
    [preferredInspectorWidth, workspaceWidth],
  );

  const style = {
    "--left-grow": String(splitRatio),
    "--right-grow": String(1 - splitRatio),
  } as CSSProperties;

  return (
    <main className="workspace" data-testid="workspace" ref={workspaceRef}>
      <div className="panes-area" data-testid="panes-area" style={style}>
        {repair && !hasDoc ? (
          <RepairPanel />
        ) : (
          <>
            <Pane paneId="left" />
            <Splitter />
            <Pane paneId="right" />
          </>
        )}
      </div>
      {inspectorOpen && (
        <InspectorResizer
          width={inspectorWidth}
          maxWidth={inspectorMaxWidth}
          onWidthChange={(width) =>
            store.getState().setInspectorWidth(clampInspectorWidth(width, workspaceWidth))
          }
        />
      )}
      <Inspector width={inspectorWidth} />
    </main>
  );
}
