import { describe, expect, it } from "vitest";
import {
  clampInspectorWidth,
  INSPECTOR_DEFAULT_WIDTH,
  INSPECTOR_MAX_WIDTH,
  INSPECTOR_MIN_WIDTH,
  inspectorMaxWidthForWorkspace,
  PANE_MIN_WIDTH,
  PANE_SPLITTER_WIDTH,
  INSPECTOR_RESIZER_WIDTH,
} from "./layout";

describe("inspector layout limits", () => {
  it("uses the hard 520px cap when the workspace width is unknown", () => {
    expect(inspectorMaxWidthForWorkspace(0)).toBe(INSPECTOR_MAX_WIDTH);
    expect(inspectorMaxWidthForWorkspace(Number.NaN)).toBe(INSPECTOR_MAX_WIDTH);
    expect(clampInspectorWidth(999)).toBe(INSPECTOR_MAX_WIDTH);
    expect(clampInspectorWidth(100)).toBe(INSPECTOR_MIN_WIDTH);
    expect(clampInspectorWidth(Number.NaN)).toBe(INSPECTOR_DEFAULT_WIDTH);
  });

  it("caps the inspector so both tree panes keep their minimum width", () => {
    const reserved =
      PANE_MIN_WIDTH * 2 + PANE_SPLITTER_WIDTH + INSPECTOR_RESIZER_WIDTH;
    expect(inspectorMaxWidthForWorkspace(900)).toBe(900 - reserved);
    expect(inspectorMaxWidthForWorkspace(900)).toBe(328);
    expect(inspectorMaxWidthForWorkspace(1200)).toBe(INSPECTOR_MAX_WIDTH);
    expect(inspectorMaxWidthForWorkspace(2000)).toBe(INSPECTOR_MAX_WIDTH);
  });

  it("never drops below the 260px minimum even for a tiny workspace", () => {
    expect(inspectorMaxWidthForWorkspace(700)).toBe(INSPECTOR_MIN_WIDTH);
    expect(clampInspectorWidth(400, 700)).toBe(INSPECTOR_MIN_WIDTH);
  });

  it("clamps and rounds requested widths against the workspace maximum", () => {
    expect(clampInspectorWidth(310.6, 900)).toBe(311);
    expect(clampInspectorWidth(500, 900)).toBe(328);
    expect(clampInspectorWidth(500, 1200)).toBe(500);
    expect(clampInspectorWidth(200, 900)).toBe(INSPECTOR_MIN_WIDTH);
  });
});
