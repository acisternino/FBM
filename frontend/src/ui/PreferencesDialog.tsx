import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  FONT_SIZE_PRESETS,
  type FontSizePreset,
  type SaveFormat,
  type ThemePreference,
} from "../model/preferences";

const THEME_OPTIONS: readonly { value: ThemePreference; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];
import { useAppStore, useAppStoreApi } from "./AppStoreContext";

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  const selector = [
    "select:not(:disabled)",
    'input:not(:disabled):not([type="radio"])',
    'input[type="radio"]:checked:not(:disabled)',
    "button:not(:disabled)",
    '[tabindex]:not([tabindex="-1"])',
  ].join(", ");
  const elements = Array.from(container.querySelectorAll<HTMLElement>(selector));
  return elements.filter((element, index) => elements.indexOf(element) === index);
}

export function PreferencesDialog() {
  const store = useAppStoreApi();
  const open = useAppStore((s) => s.preferencesOpen);
  const preferences = useAppStore((s) => s.preferences);
  const preferencesError = useAppStore((s) => s.preferencesError);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const selectRef = useRef<HTMLSelectElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement as HTMLElement | null;
    (selectRef.current ?? dialogRef.current)?.focus();
    return () => {
      const previous = previousFocus.current;
      if (previous && typeof previous.focus === "function") previous.focus();
    };
  }, [open]);

  if (!open) return null;

  const close = () => store.getState().closePreferences();

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "Tab") {
      const items = getFocusableElements(dialogRef.current);
      if (items.length === 0) return;
      event.preventDefault();
      const currentIndex = items.indexOf(document.activeElement as HTMLElement);
      const delta = event.shiftKey ? -1 : 1;
      const next =
        currentIndex === -1
          ? items[event.shiftKey ? items.length - 1 : 0]
          : items[(currentIndex + delta + items.length) % items.length];
      next?.focus();
    }
  };

  return (
    <div
      className="modal-backdrop"
      data-testid="preferences-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={dialogRef}
        className="modal-panel preferences-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preferences-title"
        data-testid="preferences-dialog"
        tabIndex={-1}
        onContextMenu={(event) => event.preventDefault()}
      >
        <h2 id="preferences-title">Preferences</h2>
        {preferencesError && (
          <p className="preferences-error" role="alert" data-testid="preferences-error">
            {preferencesError}
          </p>
        )}
        <fieldset className="preferences-group" data-testid="preferences-appearance-group">
          <legend>Appearance</legend>
          <div className="preferences-field">
            <label htmlFor="preferences-font-size">UI font size</label>
            <select
              id="preferences-font-size"
              ref={selectRef}
              data-testid="preferences-font-size"
              value={preferences.appearance.fontSize}
              onChange={(event) => {
                void store
                  .getState()
                  .setFontSize(Number(event.target.value) as FontSizePreset);
              }}
            >
              {FONT_SIZE_PRESETS.map((preset) => (
                <option key={preset.value} value={preset.value}>
                  {preset.label} ({preset.px} px)
                </option>
              ))}
            </select>
          </div>
          <div className="preferences-field">
            <label htmlFor="preferences-theme">Theme</label>
            <select
              id="preferences-theme"
              data-testid="preferences-theme"
              value={preferences.appearance.theme}
              onChange={(event) => {
                void store
                  .getState()
                  .setTheme(event.target.value as ThemePreference);
              }}
            >
              {THEME_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <p className="preferences-preview" data-testid="preferences-preview">
            Preview: Bookmarks Menu · 5,190 nodes
          </p>
        </fieldset>
        <fieldset className="preferences-group" data-testid="preferences-saving-group">
          <legend id="preferences-saving-legend">File saving</legend>
          <div
            className="preferences-radio-group"
            role="radiogroup"
            aria-labelledby="preferences-saving-legend"
          >
            <label className="preferences-radio">
              <input
                type="radio"
                name="save-format"
                value="indented"
                checked={preferences.save.format === "indented"}
                data-testid="preferences-save-format-indented"
                onChange={() => {
                  void store.getState().setSaveFormat("indented" as SaveFormat);
                }}
              />
              Indented (2 spaces)
            </label>
            <label className="preferences-radio">
              <input
                type="radio"
                name="save-format"
                value="linearized"
                checked={preferences.save.format === "linearized"}
                data-testid="preferences-save-format-linearized"
                onChange={() => {
                  void store.getState().setSaveFormat("linearized" as SaveFormat);
                }}
              />
              Linearized (single line)
            </label>
          </div>
          <p className="preferences-hint">
            Applies to future saves. Changing this does not rewrite or mark the current document
            as modified.
          </p>
        </fieldset>
        <div className="modal-actions">
          <button
            type="button"
            className="dialog-button primary"
            data-testid="preferences-close"
            onClick={close}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
