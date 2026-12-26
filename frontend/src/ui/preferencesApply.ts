import type { Preferences, ThemePreference } from "../model/preferences";
import { rowHeightForFontSize } from "../model/preferences";

let systemThemeCleanup: (() => void) | null = null;

function resolveEffectiveTheme(theme: ThemePreference): "light" | "dark" {
  if (theme === "dark") return "dark";
  if (theme === "light") return "light";
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
}

function applyResolvedTheme(theme: ThemePreference): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (!root) return;
  const resolved = resolveEffectiveTheme(theme);
  root.setAttribute("data-theme", resolved);
  root.style.colorScheme = resolved;
}

/**
 * Applies the resolved theme to <html data-theme="light|dark">. When the
 * preference is "system", follows the OS colour-scheme media query live.
 */
export function applyThemeToDocument(theme: ThemePreference): void {
  if (typeof document === "undefined") return;
  applyResolvedTheme(theme);
  if (systemThemeCleanup) {
    systemThemeCleanup();
    systemThemeCleanup = null;
  }
  if (
    theme === "system" &&
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function"
  ) {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyResolvedTheme("system");
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", onChange);
      systemThemeCleanup = () => media.removeEventListener("change", onChange);
    } else if (typeof media.addListener === "function") {
      media.addListener(onChange);
      systemThemeCleanup = () => media.removeListener(onChange);
    }
  }
}

/**
 * Applies preference-driven CSS variables/attributes to the document root.
 * Root font size is the single scaling unit for rem-based UI metrics; the
 * tree row height is kept in px and shared with the Pane virtualization math.
 */
export function applyPreferencesToDocument(preferences: Preferences): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (!root) return;
  const fontSize = preferences.appearance.fontSize;
  root.style.setProperty("--font-size-ui", `${fontSize}px`);
  root.style.setProperty("--row-height", `${rowHeightForFontSize(fontSize)}px`);
  applyThemeToDocument(preferences.appearance.theme);
}
