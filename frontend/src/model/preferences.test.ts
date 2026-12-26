import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREFERENCES,
  FONT_SIZE_PRESETS,
  fontSizePresetLabel,
  parsePreferences,
  rowHeightForFontSize,
  serializePreferences,
  type Preferences,
} from "./preferences";

describe("preferences model", () => {
  it("defaults to 14px, system theme and indented save format", () => {
    expect(DEFAULT_PREFERENCES).toEqual({
      version: 1,
      appearance: { fontSize: 14, theme: "system" },
      save: { format: "indented" },
    });
    expect(FONT_SIZE_PRESETS.map((p) => [p.label, p.value, p.px])).toEqual([
      ["Small", 12, 12],
      ["Compact", 13, 13],
      ["Default", 14, 14],
      ["Large", 16, 16],
      ["Extra large", 18, 18],
    ]);
    expect(fontSizePresetLabel(14)).toBe("Default (14 px)");
  });

  it("parses missing and empty content as silent defaults", () => {
    for (const raw of [null, undefined, "", "   \n"]) {
      const result = parsePreferences(raw);
      expect(result.preferences).toEqual(DEFAULT_PREFERENCES);
      expect(result.warning).toBeUndefined();
    }
  });

  it("falls back with a warning for malformed JSON or non-object JSON", () => {
    for (const raw of ["{", "not json", "[]", "42", "null", "\"text\""]) {
      const result = parsePreferences(raw);
      expect(result.preferences).toEqual(DEFAULT_PREFERENCES);
      expect(result.warning).toBeTruthy();
    }
  });

  it("merges known fields over defaults and rejects invalid values", () => {
    const parsed = parsePreferences(
      JSON.stringify({
        version: 7,
        appearance: { fontSize: 18, theme: "dark", unknown: true },
        save: { format: "linearized", extra: 1 },
        unknownTop: "ignored",
      }),
    );
    expect(parsed.warning).toBeUndefined();
    expect(parsed.preferences).toEqual({
      version: 1,
      appearance: { fontSize: 18, theme: "dark" },
      save: { format: "linearized" },
    });

    const invalid = parsePreferences(
      JSON.stringify({
        appearance: { fontSize: 17, theme: "neon" },
        save: { format: "compact" },
      }),
    );
    expect(invalid.warning).toBeUndefined();
    expect(invalid.preferences).toEqual(DEFAULT_PREFERENCES);

    const partiallyInvalid = parsePreferences(
      JSON.stringify({
        appearance: { fontSize: "14", theme: "light" },
        save: { format: "linearized" },
      }),
    );
    expect(partiallyInvalid.preferences).toEqual({
      version: 1,
      appearance: { fontSize: 14, theme: "light" },
      save: { format: "linearized" },
    });

    const missingSections = parsePreferences(JSON.stringify({ version: 1 }));
    expect(missingSections.preferences).toEqual(DEFAULT_PREFERENCES);
  });

  it("serializes deterministically in fixed field order", () => {
    const prefs: Preferences = {
      version: 1,
      appearance: { fontSize: 16, theme: "dark" },
      save: { format: "linearized" },
    };
    expect(serializePreferences(prefs)).toBe(
      [
        "{",
        '  "version": 1,',
        '  "appearance": {',
        '    "fontSize": 16,',
        '    "theme": "dark"',
        "  },",
        '  "save": {',
        '    "format": "linearized"',
        "  }",
        "}",
        "",
      ].join("\n"),
    );
    expect(serializePreferences(DEFAULT_PREFERENCES)).toBe(
      JSON.stringify(
        {
          version: 1,
          appearance: { fontSize: 14, theme: "system" },
          save: { format: "indented" },
        },
        null,
        2,
      ) + "\n",
    );
  });

  it("maps font presets to row heights", () => {
    expect(rowHeightForFontSize(12)).toBe(22);
    expect(rowHeightForFontSize(13)).toBe(24);
    expect(rowHeightForFontSize(14)).toBe(26);
    expect(rowHeightForFontSize(16)).toBe(30);
    expect(rowHeightForFontSize(18)).toBe(33);
  });
});
