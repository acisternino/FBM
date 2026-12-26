/**
 * Application preferences model (pure helpers only; no DOM access).
 * Preferences are application settings, never document state.
 */

export type FontSizePreset = 12 | 13 | 14 | 16 | 18;
export type ThemePreference = "system" | "light" | "dark";
export type SaveFormat = "indented" | "linearized";

export interface Preferences {
  version: 1;
  appearance: {
    fontSize: FontSizePreset;
    theme: ThemePreference;
  };
  save: {
    format: SaveFormat;
  };
}

export interface FontSizePresetOption {
  value: FontSizePreset;
  label: string;
  px: FontSizePreset;
}

export const FONT_SIZE_PRESET_VALUES: readonly FontSizePreset[] = [12, 13, 14, 16, 18];

export const FONT_SIZE_PRESETS: readonly FontSizePresetOption[] = [
  { value: 12, label: "Small", px: 12 },
  { value: 13, label: "Compact", px: 13 },
  { value: 14, label: "Default", px: 14 },
  { value: 16, label: "Large", px: 16 },
  { value: 18, label: "Extra large", px: 18 },
];

export const THEME_PREFERENCES: readonly ThemePreference[] = ["system", "light", "dark"];
export const SAVE_FORMATS: readonly SaveFormat[] = ["indented", "linearized"];

export const DEFAULT_FONT_SIZE: FontSizePreset = 14;
export const DEFAULT_THEME: ThemePreference = "system";
export const DEFAULT_SAVE_FORMAT: SaveFormat = "indented";

export const DEFAULT_PREFERENCES: Preferences = {
  version: 1,
  appearance: {
    fontSize: DEFAULT_FONT_SIZE,
    theme: DEFAULT_THEME,
  },
  save: {
    format: DEFAULT_SAVE_FORMAT,
  },
};

export interface ParsePreferencesResult {
  preferences: Preferences;
  warning?: string;
}

function defaultPreferences(): Preferences {
  return {
    version: 1,
    appearance: {
      fontSize: DEFAULT_PREFERENCES.appearance.fontSize,
      theme: DEFAULT_PREFERENCES.appearance.theme,
    },
    save: {
      format: DEFAULT_PREFERENCES.save.format,
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isFontSizePreset(value: unknown): value is FontSizePreset {
  return (
    typeof value === "number" &&
    (FONT_SIZE_PRESET_VALUES as readonly number[]).includes(value)
  );
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return (
    typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value)
  );
}

export function isSaveFormat(value: unknown): value is SaveFormat {
  return (
    typeof value === "string" && (SAVE_FORMATS as readonly string[]).includes(value)
  );
}

/**
 * Parses a raw preferences JSON document. Missing/empty content yields defaults
 * silently; malformed JSON or a non-object top level yields defaults + warning.
 * Known fields are merged over defaults and invalid values are rejected back to
 * their defaults. Unknown fields/versions are ignored and not written back.
 */
export function parsePreferences(raw: string | null | undefined): ParsePreferencesResult {
  if (raw == null || raw.trim() === "") {
    return { preferences: defaultPreferences() };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      preferences: defaultPreferences(),
      warning: "Preferences could not be read; using defaults.",
    };
  }
  if (!isRecord(parsed)) {
    return {
      preferences: defaultPreferences(),
      warning: "Preferences could not be read; using defaults.",
    };
  }
  const appearance = isRecord(parsed.appearance) ? parsed.appearance : {};
  const save = isRecord(parsed.save) ? parsed.save : {};
  const fontSize = isFontSizePreset(appearance.fontSize)
    ? appearance.fontSize
    : DEFAULT_PREFERENCES.appearance.fontSize;
  const theme = isThemePreference(appearance.theme)
    ? appearance.theme
    : DEFAULT_PREFERENCES.appearance.theme;
  const format = isSaveFormat(save.format)
    ? save.format
    : DEFAULT_PREFERENCES.save.format;
  return {
    preferences: {
      version: 1,
      appearance: { fontSize, theme },
      save: { format },
    },
  };
}

/** Deterministic pretty JSON with fixed field order and a trailing newline. */
export function serializePreferences(prefs: Preferences): string {
  const ordered: Preferences = {
    version: 1,
    appearance: {
      fontSize: prefs.appearance.fontSize,
      theme: prefs.appearance.theme,
    },
    save: {
      format: prefs.save.format,
    },
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

/** Tree row height that keeps CSS pacing proportional to the UI font size. */
export function rowHeightForFontSize(px: number): number {
  return Math.round((px * 24) / 13);
}

export function fontSizePresetLabel(value: FontSizePreset): string {
  const preset = FONT_SIZE_PRESETS.find((item) => item.value === value);
  return preset ? `${preset.label} (${preset.px} px)` : `${value} px`;
}
