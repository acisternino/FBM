import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { PANE_MIN_WIDTH } from "../model/layout";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";

export function Splitter() {
  const store = useAppStoreApi();
  const splitRatio = useAppStore((state) => state.splitRatio);
  const draggingRef = useRef(false);

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const splitter = document.querySelector<HTMLElement>('[data-testid="splitter"]');
      const area = splitter?.parentElement;
      if (!area) return;
      const rect = area.getBoundingClientRect();
      if (rect.width <= 0) return;
      const raw = (clientX - rect.left) / rect.width;
      const minPane = PANE_MIN_WIDTH;
      const minRatio = rect.width > minPane * 2 ? minPane / rect.width : 0.5;
      const clamped = Math.min(1 - minRatio, Math.max(minRatio, raw));
      store.getState().setSplitRatio(clamped);
    },
    [store],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    draggingRef.current = true;
    const onMove = (moveEvent: PointerEvent) => {
      if (!draggingRef.current) return;
      updateFromClientX(moveEvent.clientX);
    };
    const onUp = () => {
      draggingRef.current = false;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panes"
      aria-valuemin={15}
      aria-valuemax={85}
      aria-valuenow={Math.round(splitRatio * 100)}
      tabIndex={0}
      data-testid="splitter"
      onPointerDown={handlePointerDown}
      onDoubleClick={() => store.getState().setSplitRatio(0.5)}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          store.getState().setSplitRatio(splitRatio - 0.02);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          store.getState().setSplitRatio(splitRatio + 0.02);
        } else if (event.key === "Home") {
          event.preventDefault();
          store.getState().setSplitRatio(0.5);
        }
      }}
    />
  );
}
