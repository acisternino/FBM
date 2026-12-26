import { useCallback, useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  INSPECTOR_DEFAULT_WIDTH,
  INSPECTOR_KEYBOARD_STEP,
  INSPECTOR_MIN_WIDTH,
} from "../model/layout";

interface InspectorResizerProps {
  width: number;
  maxWidth: number;
  onWidthChange: (width: number) => void;
}

/**
 * Vertical drag/keyboard handle between the tree panes and the inspector.
 * Dragging left widens the inspector, dragging right narrows it; width is
 * clamped to [INSPECTOR_MIN_WIDTH, maxWidth] (dynamic workspace cap).
 * Double-click resets to the 300px default; ArrowLeft/ArrowRight resize in
 * 16px steps (Shift = 32px); Home resets.
 */
export function InspectorResizer({ width, maxWidth, onWidthChange }: InspectorResizerProps) {
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const maxWidthRef = useRef(maxWidth);
  maxWidthRef.current = maxWidth;

  const clampWidth = useCallback((value: number, max = maxWidthRef.current) => {
    if (!Number.isFinite(value)) return INSPECTOR_DEFAULT_WIDTH;
    return Math.min(max, Math.max(INSPECTOR_MIN_WIDTH, Math.round(value)));
  }, []);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    dragRef.current = { startX: event.clientX, startWidth: width };
    const onMove = (moveEvent: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      // Moving the handle left (smaller clientX) increases the inspector width.
      const next = clampWidth(drag.startWidth + (drag.startX - moveEvent.clientX));
      onWidthChange(next);
    };
    const onUp = () => {
      dragRef.current = null;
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

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? INSPECTOR_KEYBOARD_STEP * 2 : INSPECTOR_KEYBOARD_STEP;
    let next: number | null = null;
    if (event.key === "ArrowLeft") next = width + step;
    else if (event.key === "ArrowRight") next = width - step;
    else if (event.key === "Home") next = INSPECTOR_DEFAULT_WIDTH;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    onWidthChange(clampWidth(next));
  };

  return (
    <div
      className="inspector-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize inspector"
      aria-valuemin={INSPECTOR_MIN_WIDTH}
      aria-valuemax={maxWidth}
      aria-valuenow={width}
      aria-controls="inspector-panel"
      tabIndex={0}
      data-testid="inspector-resizer"
      onPointerDown={handlePointerDown}
      onDoubleClick={() => onWidthChange(clampWidth(INSPECTOR_DEFAULT_WIDTH))}
      onKeyDown={handleKeyDown}
    />
  );
}
