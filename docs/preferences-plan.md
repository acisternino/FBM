# Implementation change plan — Preferences

Status: **implemented 2026-12-26**. Implementation followed this plan end-to-end; implementation-level clarifications: Go `SavePreferences` rejects invalid UTF-8 only (semantic JSON validation remains in the frontend), malformed/non-object preferences JSON returns defaults + warning, save-conflict resolution retains the prepared save format, and App bootstrap now waits for preference loading before rendering the shell.

**Post-implementation addendum**: `appearance.theme` is no longer merely reserved — Preferences → Appearance now offers a Theme select (System default / Light / Dark) that applies the app-owned Slate & Indigo light/dark palettes live via `html[data-theme]` + `color-scheme` and persists. System follows the OS `prefers-color-scheme` live; Light/Dark override it. See `docs/implementation-plan.md` §10.1 and `README.md`; the theme notes below are historical and superseded.
Repository: `/home/andrea/Development/private/fbm` (Wails v3 + Go shell + React/TypeScript frontend).

## 1. Goal

Add a Preferences feature to fbm:

- A **File → Preferences…** menu item and standard `Ctrl/Cmd+,` shortcut opening a modal Preferences dialog.
- Dialog content laid out as **classic group boxes (stacked `<fieldset>`/`<legend>` sections)**, not tabs:
  1. **Appearance**
  2. **File saving**
- **Appearance**: a UI font-size selector. Default becomes **14 px**, presets around it: **Small (12 px), Compact (13 px), Default (14 px), Large (16 px), Extra large (18 px)**. A future theme switcher (`system`/`light`/`dark`) is reserved in the preference schema but **not exposed or applied in this change**.
- **File saving**: save format choice between **Indented (2 spaces)** (default) and **Linearized (single line)**.
- **Persistence**: preferences are stored in a user config JSON file via the Go shell, survive restarts, and never block startup if corrupt/unreadable.
- Preferences are **application settings**, not document state: they are not stored in the bookmarks JSON, do not create undo/redo entries, and do not mark the document dirty.

Explicitly out of scope for this change:

- Theme switcher UI/behaviour (keep existing `prefers-color-scheme` CSS; only persist/reserve `appearance.theme: "system"`).
- Tabs or a sidebar in the Preferences dialog; toolbar Preferences button; font-family customization; per-document settings.
- Rewriting or reformatting a clean document when the save-format preference changes.
- New third-party dependencies (use native `<select>`, radio inputs, `<fieldset>`/`<legend>`, CSS only).

## 2. Settled decisions

| Topic | Decision |
|---|---|
| Menu item | `File → Open…, Save, Save As…, ─, Preferences…, ─, Quit`. No toolbar button. Always enabled. |
| Shortcut | `Ctrl/Cmd+,` (`Preferences…` shortcut hint shown in the menu). |
| Dialog | Modal, consistent with AboutDialog/dialogs; focus trap; Esc and backdrop close; Close button; restores focus on close. Live apply, no OK/Apply/Cancel. |
| Layout | Two stacked group boxes (`fieldset` + `legend`) styled like classic Qt group boxes; no tabs. |
| Appearance control | Native `<select>` with 5 presets: Small 12 px, Compact 13 px, Default 14 px, Large 16 px, Extra large 18 px; default/default value 14. Preview sample line below the selector. |
| Theme | Not shown in UI. Schema reserves `appearance.theme` ∈ `system` \| `light` \| `dark`, default `system`; persisted and preserved, no visual effect yet. |
| Save format control | Radio group: Indented (2 spaces) and Linearized (single line). Default: indented. Hint: applies to future saves and does not rewrite/mark the current document. |
| Save-format semantics | Chosen format applies to the next actual write (Save when dirty / Save As). Changing it does not modify the document, mark it dirty, or create history. Clean same-path Save remains a no-op. |
| Serialized output | Indented: `JSON.stringify(candidate, null, 2) + "\n"` (current). Linearized: `JSON.stringify(candidate) + "\n"` (single line, trailing newline). Both go through candidate normalization, validation, prescan, atomic save, backup and fingerprint checks. Both must load in Firefox. |
| Persistence | Go `PreferencesService` writing atomically to the OS user config directory: Linux `${XDG_CONFIG_HOME:-~/.config}/fbm/preferences.json`; macOS `~/Library/Application Support/fbm/preferences.json`; Windows `%AppData%\fbm\preferences.json`. Directory `0700`, file `0600` (best-effort on non-POSIX). |
| File schema | Versioned JSON, see §4. Missing file → silent defaults. Invalid/malformed file → defaults plus a non-blocking warning; never block startup. Persistence failure → setting remains applied for the session, error shown inline in the dialog (and status error), next successful save clears it. |
| Loading | Load preferences at app bootstrap before the shell renders (no font-size flash); apply CSS variables after load. Default fallback is 14 px. |
| Documentation impact | This supersedes the prior “always 2-space indented” choice in D6 (new: default indented, user-selectable linearized) and raises the base UI font from 13 px to 14 px. Update `docs/implementation-plan.md`, `README.md`, `AGENTS.md`, and `docs/m9-acceptance.md` as described in §9. |

## 3. Current-code facts to account for

- Base typography is currently `body { font-size: 13px }`; component styles hard-code 10–12.5 px font sizes and fixed px heights in `frontend/src/ui/tokens.css` and `shell.css` (menu 28px, toolbar 38px, status 24px, row height 24px, inspector width 300px, etc.).
- Tree virtualization in `frontend/src/ui/Pane.tsx` hard-codes `const ROW_HEIGHT = 24` for scroll math and spacer heights. It must follow the selected font size; CSS row height and JS row height must agree.
- App bootstrap is in `frontend/src/App.tsx`; shell layout/keyboard guard is in `frontend/src/ui/AppShell.tsx`. Global shortcuts are ignored while `aboutOpen`; add the same guard for preferences.
- Menu definitions live in `frontend/src/ui/MenuBar.tsx` (`MENUS` array); commands/labels/enabled logic in `frontend/src/model/commands.ts`; command IDs and shortcut resolution in `frontend/src/keys/keymap.ts`.
- Dialog styling and behaviour patterns exist in `frontend/src/ui/AboutDialog.tsx`, `SaveConflictDialog.tsx`, `UnsavedDialog.tsx`, and `shell.css`.
- Save pipeline is `frontend/src/schema/places/serialize.ts`: `buildNormalizedCandidate`, `serializeCandidate`, `serializeDocument`, `prepareSave`. Store save/save-as flows in `frontend/src/model/store.ts` call `prepareSave(doc)` and set status messages (`Saved 2-space indented copy to …`).
- Platform seam: `FileProvider` in `frontend/src/platform/fileProvider.ts`, implementations `platform/wails.ts` and `platform/fake.ts`, lazy bootstrap in `platform/index.ts`. Go service is `internal/docsvc/service.go`, registered in `main.go`; generated bindings live under `frontend/bindings/fbm/internal/docsvc/`.
- Tests: Vitest/React Testing Library (`frontend/src/**/*.test.ts(x)`), Playwright Chromium e2e (`frontend/e2e/*.spec.ts`), Go tests (`internal/docsvc/*_test.go`), Firefox acceptance script `frontend/scripts/m9-firefox-acceptance.mjs`. Verification commands (from `AGENTS.md`): `wails3 task typecheck`, `wails3 task test`, `wails3 task test:e2e`, `wails3 task test:firefox`, `wails3 task build`. No system package installation is expected; ask the user if anything is missing.

## 4. Preference model and persistence

### 4.1 Schema (frontend authority)

Create `frontend/src/model/preferences.ts`:

```ts
export type FontSizePreset = 12 | 13 | 14 | 16 | 18;
export type ThemePreference = "system" | "light" | "dark";
export type SaveFormat = "indented" | "linearized";

export interface Preferences {
  version: 1;
  appearance: { fontSize: FontSizePreset; theme: ThemePreference };
  save: { format: SaveFormat };
}
```

- `DEFAULT_PREFERENCES`: `{ version: 1, appearance: { fontSize: 14, theme: "system" }, save: { format: "indented" } }`.
- `FONT_SIZE_PRESETS` constant containing value + label + px for the five options, in ascending order.
- `parsePreferences(raw: string | null | undefined): { preferences: Preferences; warning?: string }`:
  - empty/missing → defaults, no warning;
  - malformed JSON → defaults + warning;
  - otherwise merge known fields over defaults, accepting only allowed values (`fontSize` in preset set, `theme` in allowed set, `format` in allowed set); reject invalid values back to defaults. Unknown fields/versions are ignored and not written back.
- `serializePreferences(prefs): string`: deterministic pretty JSON (`JSON.stringify(prefs, null, 2) + "\n"`) with field order `version`, `appearance.fontSize`, `appearance.theme`, `save.format`.
- `rowHeightForFontSize(px): number` = `Math.round(px * 24 / 13)` → 12→22, 13→24, 14→26, 16→30, 18→33 px (matches current 24 px at 13 and 1.846rem CSS ratio).
- Pure helpers only; no DOM access in this file.

### 4.2 Go service

Add `internal/docsvc/preferences.go` (new `PreferencesService` registered in `main.go` alongside `DocumentService`):

- Constructor resolves config dir from `os.UserConfigDir()` + `fbm`; expose an internal/test constructor accepting an explicit directory (so Go tests use `t.TempDir()` and never touch the real user config).
- `LoadPreferences() (string, error)`: read `<configDir>/preferences.json`; if it does not exist return `("", nil)`; return raw UTF-8 string. Do not parse/validate in Go (frontend owns validation).
- `SavePreferences(raw string) error`: ensure dir exists (`0700`), reject invalid UTF-8 or non-JSON? At minimum reject invalid UTF-8; write atomically (temp in same dir → write → fsync → chmod `0600` → rename → fsync dir where supported), clean up temp on error; guard with a mutex. Reuse/adapt existing atomic write helpers in `internal/docsvc` where practical.
- Never log or expose preference contents beyond returning errors.
- Regenerate Wails bindings (`wails3 generate bindings` or a build task that does it).

### 4.3 Platform seam

Extend `FileProvider` (or add an app-platform provider passed alongside it) with:

```ts
loadPreferences(): Promise<string>;
savePreferences(raw: string): Promise<void>;
```

Recommended minimal wiring: add these two methods to `FileProvider` and all implementations (`wails.ts`, lazy wrappers in `platform/index.ts`, `fake.ts`).

- Wails implementation calls the generated `PreferencesService` bindings.
- Fake provider stores the raw preferences string in memory (default: empty → defaults). Expose test/debug hooks: seed raw preferences before load, read the saved raw string, simulate save failure (`failNextPreferencesSave` or similar). Keep existing fake document-provider behaviour unchanged.

## 5. Font scaling and default 14 implementation

Goal: every preset scales the UI coherently and legibly, with no clipping or layout breakage at 900×560 minimum window or 1200×760 default window.

1. **Scaling mechanism (recommended)**: make root font size the scaling unit:
   - `tokens.css`: `:root { --font-size-ui: 14px; }`, `html { font-size: var(--font-size-ui); }`, and default `--row-height: 26px` fallback.
   - Convert typography/vertical metric px values in `shell.css`/`tokens.css` to `rem` relative to the old 13 px baseline: `Npx` → `(N/13)rem` (e.g. body 13→`1rem`, menu text 12→`0.923rem`, tree rows 12.5→`0.962rem`, small 11→`0.846rem`, menu height 28→`2.154rem`, toolbar 38→`2.923rem`, status 24→`1.846rem`, control heights/paddings similarly). Then preset 13 reproduces today's look, preset 14 is the new default (≈7.7% larger), and other presets scale proportionally.
   - Keep structural horizontal sizes that could overflow minimum window in px (pane `min-width` ~280px, inspector width 300px, splitter width, window min sizes) or use bounded `clamp()`; confirm menu dropdowns/dialogs/status bar fit at 18 px.
   - Do **not** use CSS `zoom`/`transform: scale()` (breaks pointer/DnD coordinates and virtualization).
2. **Applying preferences**: helper `applyPreferencesToDocument(prefs)` sets `html` inline CSS vars: `--font-size-ui: <px>px` and `--row-height: <rowHeightForFontSize(px)>px`. Call synchronously on load and whenever font size changes (in AppShell effect or store action); keep CSS fallback default 14 px so a missing/delayed preference never crashes.
3. **Virtualization**: in `Pane.tsx`, replace hard-coded `ROW_HEIGHT = 24` with the current preference-derived row height (shared helper or store read), including scroll math, spacers and cursor reveal. Update any tests/benchmarks that assumed 24 px. Check hover/drop-target rects still use DOM rects (they should continue to work).
4. **Default bump**: update tokens/docs from 13 px base to 14 px base; token fallback values (`--row-height` etc.) match default 14.

## 6. UI implementation

### 6.1 Command, menu, shortcut

- Add command ID `preferences.open` (label `Preferences…`), always enabled in `isCommandEnabled`; dispatch opens preferences (`openPreferences()` store action). Add shortcut `{ key: ",", primary: true }` in keymap (`Ctrl/Cmd+,`) and ensure shortcut resolution works and does not fire while another modal is open.
- `MenuBar.tsx`: File entries become Open…, Save, Save As…, separator, Preferences…, separator, Quit. Keep Help → About. Menu item shows shortcut hint via existing `formatShortcut`. Toolbar is unchanged.
- `AppShell.tsx`: block global shortcuts when `preferencesOpen` (same guard as `aboutOpen`); render `{preferencesOpen && <PreferencesDialog />}`; ensure dialog and other modals don’t conflict.

### 6.2 `PreferencesDialog.tsx`

- New component styled consistently with existing modal dialogs (`modal-backdrop`, panel ~460–520 px max-width, `role="dialog"`, `aria-modal="true"`, labelled title “Preferences”).
- Two stacked grouped sections using `<fieldset>` + `<legend>` (styled as classic group boxes):
  - **Appearance**: label “UI font size”, `<select>` with the five presets (value = numeric px; option text e.g. `Default (14 px)`), selected from store; a preview line (`Preview: Bookmarks Menu · 5,190 nodes`) rendered at the current UI font so changes are visible live. No theme control.
  - **File saving**: radio group `name="save-format"` with “Indented (2 spaces)” and “Linearized (single line)”; helper text: `Applies to future saves. Changing this does not rewrite or mark the current document as modified.`
- Footer: Close button (primary); no OK/Apply/Cancel. Esc, backdrop click and Close close the dialog. Focus trap (Tab/Shift+Tab stays within controls), initial focus on font-size select (or dialog panel if missing), restore focus to the element active before opening. No default webview context menu inside.
- Live behavior: changing font size updates preferences state, CSS variables, and persists immediately; changing format updates preferences state and persists immediately without touching document history/dirty state. If persistence fails, show an inline `role="alert"` error inside the dialog (and status error); value stays applied for session; clear error on next successful save.
- Accessibility: labelled controls, fieldset/legend grouping, radiogroup semantics, focus ring visible; dialog fits at 900×560 and at 18 px font.

## 7. Save format integration

- `serialize.ts`:
  - `serializeCandidate(candidate, format: SaveFormat = "indented")`: indented keeps `JSON.stringify(candidate, null, 2) + "\n"`; linearized returns `JSON.stringify(candidate) + "\n"`.
  - `serializeDocument(doc, format = "indented")`.
  - `prepareSave(doc, format: SaveFormat = "indented")` serializes with format and runs the same output prescan.
- Store save actions (`saveDocument`, `saveAsCopy` and any repair→normal save path using `prepareSave`) pass the current `preferences.save.format`.
- Status messages: keep same-path `Saved <path>`; Save As message format-aware: `Saved 2-space indented copy to <path>` for indented and `Saved linearized copy to <path>` for linearized (update existing tests/docs expecting the old string when linearized is selected; indented default preserves existing message).
- Preferences changes do not call save actions, do not mark dirty, do not add undo entries, and do not alter existing file until next actual Save/Save As. If document is clean, Save remains no-op as before (hint in the dialog explains).
- Firefox acceptance: add a `linearized` saved-output case (use `prepareSave` with `linearized` for a representative document, assert single-line output with trailing newline, restore in Firefox via the existing harness, verify export semantics). Update `docs/m9-acceptance.md` case list/count.

## 8. Loading, errors, and lifecycle

- App bootstrap: after resolving provider, load preferences before rendering shell (`loadPreferences` store action); apply CSS vars; open startup document after (or in parallel only after prefs applied). On load: missing → defaults silently; malformed/invalid → defaults + non-blocking status warning (`Preferences could not be read; using defaults.`); read I/O errors likewise. Never block app startup.
- Store initial state includes `preferences: Preferences` (defaults), `preferencesOpen: false`, `preferencesError: string | null`, maybe `preferencesLoaded`. Preferences are not part of history/document snapshots and are preserved across file open/close/repair transitions.
- Opening Preferences: store action sets `preferencesOpen=true`; close sets false. Opening another modal while preferences open is not possible via blocked global shortcuts; menu interactions still follow existing single-modal patterns.
- Persistence write serialization: on each preference change, update state immediately, apply CSS (font only), call `provider.savePreferences(serializePreferences(prefs))`; handle failure as in §6.2. Avoid stale writes overwriting newer values if calls overlap (serialize with promise chain/last-write queue or await sequentially).
- Windows/macOS/Linux: Go `os.UserConfigDir()` handles platform base paths; create `fbm` subdir; document Linux path in docs.

## 9. Tests and verification

Add/update tests:

1. **Unit (`frontend/src/model/preferences.test.ts`)**: defaults (14px, system, indented); parse missing/empty/malformed JSON/unknown fields/invalid values/version; serialize deterministic order/value; row height mapping for all presets.
2. **Unit (`schema/places/serialize*.test.ts`)**: indented vs linearized exact strings (linearized is one line + trailing `\n`, no `\n` inside JSON); both pass prescan; preparation with format; default stays indented; normalized candidate identical across formats.
3. **Store tests (`store.test.ts`, `commands.test.ts`)**: loadPreferences success/malformed/error; set font + CSS variable/row-height behavior; set format doesn't dirty/history; save/save-as content uses current format; linearized Save As status text; preferences save failure keeps applied value and records error, clears on later success; command enabled/dispatch/keymap shortcut; preferences survive document open/repair; store without load defaults 14.
4. **Component (`AppShell.test.tsx` / new `PreferencesDialog.test.tsx`)**: File menu shows Preferences… with Ctrl/Cmd+,; opens dialog; two fieldset/legend group boxes; font select options/labels/default; changing updates CSS vars live; radio format options/default/hint; Esc/backdrop/Close/focus trap/focus restore; inline persistence error; no toolbar change; global shortcuts suppressed while open.
5. **Playwright (`frontend/e2e/preferences.spec.ts`)**: open via File menu and `Control+,`; change font size (verify CSS var/row height/visible layout); choose linearized, edit and save-as, assert saved content in fake provider is single-line + trailing newline and status says linearized; verify default indented save still 2-space; verify changing format doesn't dirty; verify preference raw persisted in fake provider debug hook; dialog accessibility/focus.
6. **Go (`internal/docsvc/preferences_test.go`)**: missing file returns `("", nil)`; save/load roundtrip; directory creation + file mode `0600` (skip POSIX-only assertions on Windows); invalid UTF-8 rejected; atomic temp cleanup/no leftover on error where testable; custom config dir does not touch real user config.
7. **Firefox acceptance** (`wails3 task test:firefox`): existing 5 cases pass + linearized case passes; update docs count.
8. **Visual/perf checks**: at each preset (12/13/14/16/18) inspect default 1200×760 and minimum 900×560, light+dark: no clipped text, status bar hides/truncates gracefully, inspector usable, menus/dialogs fit, tree row virtualization alignment correct; run `wails3 task bench:m3` if row-height changes affect benchmark assumptions; build AppImage unaffected unless specifically re-tested (optional; at least `wails3 task build`).

Required verification commands before reporting done: `wails3 task typecheck`, `wails3 task test`, `wails3 task test:e2e`, `wails3 task test:firefox`, `wails3 task build`. State clearly what ran/passed and anything not run. No system installs expected.
   - Playwright uses system Chromium; Firefox acceptance uses installed `firefox` per AGENTS.md.

## 10. Documentation updates

- `docs/implementation-plan.md`: update D6/save format wording (default indented, user-selectable linearized via Preferences; both valid for Firefox), §7/§11/§12 save pipeline & status messages, §10.1 UI shell (Preferences menu item, modal with group boxes, base UI font default 14 px + presets, persistence), add preferences to layout/milestones/testing/risks as appropriate. Note D6 is intentionally revised by user.
- `README.md`: mention Preferences (font size + save format), default 14 px, linearized option, config path; update claims “2-space indented” where they mean default.
- `AGENTS.md`: current status/description; verification commands unchanged; note preferences path/service and no theme UI yet.
- `docs/m9-acceptance.md`: document Preferences/preferences persistence in manual checklist, linearized acceptance case.
- Keep this plan file as the change spec; update if implementation discovers a necessary deviation.

## 11. Suggested implementation order and commits (Conventional Commits)

1. `feat: add preferences model and Go preferences service` — model/parse/serialize/row-height helpers, Go `PreferencesService`, provider seam + fake hooks, tests.
2. `feat: add Preferences dialog and menu command` — command/shortcut/menu item, store state/actions, PreferencesDialog with group boxes, CSS, focus/keyboard tests.
3. `feat: scale UI typography from configurable base size` — default 14, rem-based scaling, CSS variable apply, virtualization row height, update snapshots/tests/benchmark checks.
4. `feat: support linearized save format preference` — serializer/prepareSave/store/save flows/status messages/tests, Firefox linearized acceptance case.
5. `docs: document preferences and save format changes` — docs updates, final verification.

(Adjust commit granularity as needed; every commit must pass relevant tests; do not commit unrelated changes. Stop after completing this plan and report back for user review; do not start unrelated features.)

## 12. Acceptance criteria checklist

- [ ] File menu contains Preferences… (separated from Quit); `Ctrl/Cmd+,` opens it; toolbar unchanged.
- [ ] Modal Preferences dialog uses two stacked group boxes (Appearance, File saving) — no tabs; focus trap/Esc/backdrop/Close/focus restore work.
- [ ] UI font size select has presets **Small 12**, **Compact 13**, **Default 14**, **Large 16**, **Extra large 18**; default is **14 px**; changing applies live to all UI incl. tree row height/virtualization and persists.
- [ ] Theme preference reserved (`system` default) in schema; no UI control or visual change yet.
- [ ] Save format radio: Indented (2 spaces) default and Linearized (single line); selecting applies to next Save/Save As only; does not dirty/rewrite document; linearized output is single line with trailing newline and Firefox-loadable; indented output unchanged.
- [ ] Preferences persist via Go atomic config file at OS user config dir (`fbm/preferences.json`); missing file uses defaults; malformed/unreadable file falls back safely with non-blocking warning; persistence failure shown inline/status without losing session value.
- [ ] Preferences are outside document/history/undo/dirty state.
- [ ] All unit/component/e2e/Go/Firefox tests and `wails3 task build` pass; docs updated; conventional commits used.
- [ ] UI looks correct in light/dark at every font preset, minimum and default window sizes; no system packages installed.
