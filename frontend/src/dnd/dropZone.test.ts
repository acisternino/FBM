import { describe, expect, it } from "vitest";
import {
  CONTAINER_EDGE_RATIO,
  isCopyModifierState,
  zoneForRow,
} from "./dropZone";

describe("pointer drop zone math", () => {
  const rect = { top: 100, height: 24 };

  it("splits folder rows into before / into / after zones", () => {
    expect(zoneForRow(100, rect, "folder")).toBe("before");
    expect(zoneForRow(100 + 24 * (CONTAINER_EDGE_RATIO - 0.05), rect, "folder")).toBe(
      "before",
    );
    expect(zoneForRow(100 + 12, rect, "folder")).toBe("into");
    expect(zoneForRow(100 + 24 * (1 - CONTAINER_EDGE_RATIO + 0.05), rect, "folder")).toBe(
      "after",
    );
    expect(zoneForRow(124, rect, "folder")).toBe("after");
  });

  it("splits leaf rows into before / after without an into zone", () => {
    expect(zoneForRow(111, rect, "bookmark")).toBe("before");
    expect(zoneForRow(112, rect, "bookmark")).toBe("after");
    expect(zoneForRow(123, rect, "separator")).toBe("after");
    expect(zoneForRow(123, rect, "opaque")).toBe("after");
  });

  it("handles degenerate row height safely", () => {
    expect(zoneForRow(100, { top: 100, height: 0 }, "folder")).toBe("into");
    expect(zoneForRow(100, { top: 100, height: 0 }, "bookmark")).toBe("after");
  });

  it("selects copy modifier per platform (D12)", () => {
    expect(isCopyModifierState({ ctrl: true, alt: false }, false)).toBe(true);
    expect(isCopyModifierState({ ctrl: false, alt: true }, false)).toBe(false);
    expect(isCopyModifierState({ ctrl: false, alt: true }, true)).toBe(true);
    expect(isCopyModifierState({ ctrl: true, alt: false }, true)).toBe(false);
  });
});
