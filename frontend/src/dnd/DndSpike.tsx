import { CustomPointerSpike } from "./CustomPointerSpike";
import "./DndSpike.css";

export function DndSpike() {
  return (
    <div className="dnd-spike" data-testid="dnd-spike">
      <div className="spike-intro">
        <h2>Real-WebView pointer DnD risk spike</h2>
        <p>
          Drag a non-built-in row between the two panes. Row edges drop before/after; the middle of a
          folder row drops into it (append). Hover over a collapsed folder for 500 ms to expand it. Hold
          the pointer near a pane&apos;s top/bottom edge to auto-scroll. Hold Ctrl (Option on macOS) while
          dragging to switch to copy mode. Press Esc to cancel. Built-in roots are locked drop targets for
          before/after and are never drag sources. Chosen implementation: the thin custom pointer-event
          layer (see docs/dnd-spike.md).
        </p>
      </div>
      <CustomPointerSpike />
    </div>
  );
}
