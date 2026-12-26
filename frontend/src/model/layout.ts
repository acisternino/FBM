/**
 * Shared layout limits for the resizable inspector sidebar and the two tree
 * panes. The CSS keeps `.pane { min-width: 280px }` and the pane splitter at
 * 6px; these constants are the single source of truth for the JS clamping so
 * dragging the inspector wider never squeezes the two tree panes below their
 * minimum width.
 */
export const PANE_MIN_WIDTH = 280;
export const PANE_SPLITTER_WIDTH = 6;

export const INSPECTOR_MIN_WIDTH = 260;
export const INSPECTOR_MAX_WIDTH = 520;
export const INSPECTOR_DEFAULT_WIDTH = 300;
export const INSPECTOR_RESIZER_WIDTH = 6;
export const INSPECTOR_KEYBOARD_STEP = 16;

/**
 * Maximum inspector width allowed in a workspace of `workspaceWidth` px:
 * the hard 520px cap, additionally limited so both tree panes (including the
 * pane splitter and inspector resizer) can stay at their 280px minimum.
 * Unknown/zero workspace widths fall back to the hard cap.
 */
export function inspectorMaxWidthForWorkspace(workspaceWidth: number): number {
  if (!Number.isFinite(workspaceWidth) || workspaceWidth <= 0) {
    return INSPECTOR_MAX_WIDTH;
  }
  const reservedForPanes =
    PANE_MIN_WIDTH * 2 + PANE_SPLITTER_WIDTH + INSPECTOR_RESIZER_WIDTH;
  const available = Math.floor(workspaceWidth - reservedForPanes);
  return Math.max(
    INSPECTOR_MIN_WIDTH,
    Math.min(INSPECTOR_MAX_WIDTH, available),
  );
}

/** Clamp a requested inspector width to [260, dynamic max] and round to px. */
export function clampInspectorWidth(width: number, workspaceWidth = 0): number {
  if (!Number.isFinite(width)) return INSPECTOR_DEFAULT_WIDTH;
  const max = inspectorMaxWidthForWorkspace(workspaceWidth);
  return Math.min(max, Math.max(INSPECTOR_MIN_WIDTH, Math.round(width)));
}
