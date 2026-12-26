import type { Preferences } from "../model/preferences";
import { rowHeightForFontSize } from "../model/preferences";

/**
 * Applies preference-driven CSS variables to the document root. Root font size
 * is the single scaling unit for rem-based UI metrics; the tree row height is
 * kept in px and shared with the Pane virtualization math.
 */
export function applyPreferencesToDocument(preferences: Preferences): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (!root) return;
  const fontSize = preferences.appearance.fontSize;
  root.style.setProperty("--font-size-ui", `${fontSize}px`);
  root.style.setProperty("--row-height", `${rowHeightForFontSize(fontSize)}px`);
}
