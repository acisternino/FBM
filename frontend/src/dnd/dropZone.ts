import type { DropZone } from "../model/dnd";

/** Row-zone thresholds shared by pointer DnD (plan §8). */
export const DRAG_THRESHOLD_PX = 4;
export const HOVER_EXPAND_MS = 500;
export const AUTO_SCROLL_EDGE_PX = 28;
export const AUTO_SCROLL_STEP_PX = 10;
export const CONTAINER_EDGE_RATIO = 0.3;

export function zoneForRow(
  clientY: number,
  rect: { top: number; height: number },
  kind: string,
): DropZone {
  const ratio = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
  if (kind === "folder") {
    if (ratio < CONTAINER_EDGE_RATIO) return "before";
    if (ratio > 1 - CONTAINER_EDGE_RATIO) return "after";
    return "into";
  }
  return ratio < 0.5 ? "before" : "after";
}

export function isCopyModifierState(
  mods: { ctrl: boolean; alt: boolean },
  isMac: boolean,
): boolean {
  return isMac ? mods.alt : mods.ctrl;
}
