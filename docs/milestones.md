# Development milestones and implementation notes

Historical, development-facing notes moved out of the README. This document keeps per-milestone implementation details and verification notes, including Preferences and Delete internals, for contributors who need them. The user-facing overview lives in [`README.md`](../README.md); the authoritative specification is [`docs/implementation-plan.md`](implementation-plan.md), with acceptance and packaging evidence in [`docs/m9-acceptance.md`](m9-acceptance.md).

## New folder inside (Milestone 13)

- **Approved scope**: D2 was revised again on 2026-12-29 to allow one
  additional creation command: folder rows expose **New folder inside** before
  **Sort by title**. General creation remains out of scope. Activation appends
  exactly one new folder as the clicked folder's LAST child with default title
  `New folder`; there is no confirmation, naming dialog, automatic title focus,
  numbering/unique-name rewriting, toolbar/menu command, or global shortcut.
  Duplicate titles are valid, and multi-selection never batches creation.
- **Schema/model**: `schema/places/folder.ts` provides the canonical folder
  factory exported through the Places adapter; it reuses
  `allocateFreshIdentity` with no second allocator and writes exact raw key
  order `guid`, `title`, `index`, `dateAdded`, `lastModified`, `id`,
  `typeCode: 2`, `type: "text/x-moz-place-container"`, with no `root`,
  `children`, `uri`, `tags`, `iconUri`, or unknown fields. `model/folder.ts`
  plans against `validateDestination`-style guards (built-in root contents
  allowed; document root, extra/legacy root subtrees, stale/missing/non-folder
  targets, repair mode, and depth violations rejected). `insertFolderInside`
  completes validation before allocation and treats thrown timestamp/GUID/ID
  failures or exhaustion atomically.
- **Mutation/history**: only the new node, the parent children/`lastModified`
  (clamped ≥ `dateAdded`), and monotonic `nextId` change; existing siblings keep
  raw fields/timestamps, empty folders omit `children`, and indexes normalize on
  save. One **Add folder** history entry restores exact GUID/numeric
  ID/timestamps/position plus supported active-pane/selection/cursor/dirty state;
  redo reuses the same identity, `nextId` never decreases, existing clipboard
  entries remain valid, and the originating pane becomes active with the
  destination auto-expanded and the new folder selected/cursor/anchor. The
  other pane reconciles while preserving GUID-based state.
- **Context-menu/UI**: the originating pane's tree receives focus (not the
  title input), the inspector opens on the new folder, and pending editor
  draft/error/focus state is cleared so it cannot attach to the new folder.
  Disabled menu items expose accessible reasons. Success status is
  `Added folder inside "<label>" — Ctrl+Z/Cmd+Z to undo` with the
  platform-appropriate modifier and friendly built-in-root labels. Existing
  folder-menu focus expectations were intentionally updated for the new first
  item.
- **Verification (2026-12-29)**: `make check` passed version sync, typecheck,
  Go tests, **405 Vitest tests** (33 files), and **38 Chromium Playwright tests**.
  Vitest jsdom concurrency is capped at four workers after the larger suite
  exposed CPU/memory timeout contention; test timeouts and coverage were not
  weakened. `make build` passed; `make test-firefox` passed **9/9 actual cases** with
  Firefox 162.0.2. The new `create-empty-folder` case used 4,539 input bytes,
  imported 7 bookmarks, round-tripped 15 nodes, and verified the empty folder's
  GUID, title, type/typeCode, parent, exact last-child order, and continued
  emptiness. Real-WebView/per-OS manual checks remain unrun.

## Non-folder context-menu actions (Milestone 12)

- **Approved scope**: D2 was revised on 2026-12-29 to allow only separator
  creation through **Add separator below**. All non-folder rows expose Open in
  Firefox and Add separator below with independent, accessible disabled states;
  folder Sort remains available. A uniform originating-pane focus/active policy
  replaced the previous inactive-pane focus mismatch, including Sort.
- **Separator model**: `model/separator.ts` strictly plans visible target and
  editable-parent insertion; `insertSeparatorBelow` uses the shared fresh
  GUID/high-water-ID allocator and canonical raw key order. Every activation
  inserts at `targetIndex + 1`, including end/consecutive cases. Thrown GUID/ID
  failures are atomic, parent `lastModified` and `nextId` advance correctly, and
  one **Add separator** history entry restores exact identity/timestamps on redo.
- **Open in Firefox**: the schema classifier and Go validator share HTTP(S)
  authority/code-point rules and reject `place:` before launch. Pending URI
  gating is target+field-specific and respects inspector blur/commit ordering.
  A dedicated generation plus status identity prevents stale async results.
- **Native launcher**: `internal/firefox` implements direct no-shell process
  arguments, exact-path/bare-name `FIREFOX_BIN`, Linux discovery, macOS bundle
  preflight, and Windows HKCU/HKLM 32/64-bit registry discovery. Wails bindings
  and fake provider recording/failure hooks are tracked.
- **Firefox compatibility decision**: a real Firefox 162.0.2 disposable-profile
  spike passed local HTTP(S) startup opening but produced **Problem loading
  page** for matching and missing `place:` queries. Existing-instance headless
  handoff was inconclusive. The maintainer revised Open to HTTP(S)-only;
  `place:` remains editable/preserved but is never launched.
- **Verification (2026-12-29)**: `make check` passed version sync, typecheck,
  Go tests, **387 Vitest tests**, and **35 Chromium tests**; `make build`
  passed; all **8/8 Firefox restore cases** passed. The new `insert-separator`
  case round-tripped 7 bookmarks/15 nodes and preserved the inserted GUID,
  type, position, and neighbors. macOS/Windows launcher test packages compiled;
  their runtime discovery and all real-WebView/per-OS checks remain unrun.

## Delete (Milestone 11)

- **Schema and model**: `schema/places/references.ts` shares its exact
  `place:` query-token visitor between copy rewriting and delete detection.
  `model/delete.ts` resolves UI targets and strictly plans atomic deletions;
  `deleteNodes` in `model/operations.ts` removes complete subtrees immutably,
  touches only surviving parents, preserves raw fields/`nextId`, and enforces
  locked roots plus D14 before any mutation.
- **Interaction**: plain `Delete` uses the active pane's operable selection and
  falls back to the cursor only for an empty raw selection; macOS also maps
  tree-focused `Backspace`. Text inputs, modified shortcuts, key repeat, other
  panels/dialogs, and active drags are guarded. Deletes of at least 10 distinct
  nodes open a Cancel-first accessible confirmation dialog; smaller deletes are
  immediate.
- **State and history**: each pane computes cursor/anchor fallback from its own
  pre-delete visible rows. One `Delete` history entry restores exact document
  data and selection/cursor, with `restoreExpandedIds` limited to deleted
  subtree containers that had been expanded. Editor/context-menu/cut-clipboard
  state is reconciled, copy snapshots survive, and successful deletes request
  tree focus. Shared presentation helpers keep dialog/status counts and
  dangling-`place:` warnings identical.
- **Verification**: schema reference, delete model/operation/sort, history,
  store/command/presentation, AppShell and dialog tests cover strict atomicity,
  threshold boundaries, stale-prompt revalidation, both-pane undo/redo,
  clipboard/editor cleanup, exact messages, focus and keyboard behavior.
  `frontend/e2e/delete.spec.ts` adds 10 Chromium flows including save/reopen and
  drag suppression; the complete Chromium suite passed 32/32 tests. The seventh
  real-Firefox case passed on 2026-12-27:
  `delete-with-dangling-place-ref` round-tripped 267 bookmarks/298 nodes and
  preserved the external dangling URI byte-for-byte.
- **Final verification (2026-12-27)**: `make check` passed version sync,
  typecheck, Go tests, 314 Vitest tests and 32 Chromium tests; `make build`
  passed; all seven Firefox cases passed. Real-WebView/per-OS manual checks,
  packaging/install certification, signing and notarization remain unrun release
  tasks.

## Preferences (post-Milestone 9 addendum)

- **Menu and dialog**: `File → Preferences…` (separated from Quit) with the
  standard `Ctrl/Cmd+,` shortcut opens a modal dialog styled like the other
  dialogs (focus trap, Esc/backdrop/Close, focus restore, live apply with no
  OK/Apply/Cancel). The toolbar is unchanged. Content uses two stacked classic
  group boxes (`<fieldset>`/`<legend>`), no tabs: **Appearance** and **File
  saving**.
- **Font size**: native `<select>` with presets **Small (12 px)**, **Compact (13
  px)**, **Default (14 px, default)**, **Large (16 px)**, **Extra large (18
  px)** and a live preview line. Root font size is the scaling unit
  (`html { font-size: var(--font-size-ui) }`) with rem-based typography/vertical
  metrics relative to the old 13 px baseline; structural horizontal sizes stay
  px for the 900×560 minimum window. Tree virtualization row height follows the
  preset via the shared `rowHeightForFontSize` helper (`--row-height`: 12→22,
  13→24, 14→26, 16→30, 18→33 px) so CSS and JS scroll/spacer math agree (no CSS
  zoom/transform).
- **Save format**: radio group **Indented (2 spaces)** (default) and
  **Linearized (single line)**; output is
  `JSON.stringify(candidate, null, 2) + "\n"` or
  `JSON.stringify(candidate) + "\n"` respectively, both through normalized
  candidate validation, output pre-scan, atomic save, backup and fingerprint
  checks. The chosen format applies to the next actual Save/Save As; changing it
  does not rewrite or dirty the current document and clean same-path Save stays
  a no-op. Save As reports `Saved 2-space indented copy to …` or
  `Saved linearized copy to …`; same-path Save keeps `Saved <path>`.
- **Theme (System / Light / Dark)**: the Appearance group has a native Theme
  `<select>` (System default, Light, Dark), applied live without reload via
  `html[data-theme="light|dark"]` + `color-scheme` and persisted. System
  resolves from `matchMedia("(prefers-color-scheme: dark)")` and listens for
  live OS changes; Light/Dark override the OS. Both modes are app-owned **Slate
  & Indigo** palettes (cool slate surfaces + indigo accent in light, deep
  navy-slate surfaces + soft periwinkle accent in dark) with colored
  folder/bookmark kind chips, accent tint rows, tinted chrome, rounded controls
  and soft popover shadows; no OS accent/GTK/Qt theme colors are imported.
  Native OS title-bar chrome still follows the OS appearance when manually
  overridden.
- **Persistence**: Go `PreferencesService` (`internal/docsvc/preferences.go`)
  atomically stores versioned JSON at the OS user config directory — Linux
  `${XDG_CONFIG_HOME:-~/.config}/FBM/preferences.json`, macOS
  `~/Library/Application Support/FBM/preferences.json`, Windows
  `%AppData%\FBM\preferences.json` — creating the directory `0700` and writing
  the file `0600` (best-effort on non-POSIX), with invalid UTF-8 rejected and
  temp cleanup on failure. Preferences load at bootstrap before the shell
  renders (no font-size flash); missing file uses defaults silently,
  malformed/unreadable content falls back to defaults with the non-blocking
  status warning `Preferences could not be read; using defaults.`. Persistence
  failure keeps the value for the session, shows an inline `role="alert"` error
  and status error, and clears on the next successful save. Preferences are
  application settings: not in the bookmarks JSON, outside
  undo/redo/history/dirty state, preserved across open/close/repair transitions.
- **Tests**: `frontend/src/model/preferences.test.ts`,
  `frontend/src/schema/places/serialize.test.ts`, store/commands/keymap/AppShell
  tests (dialog group boxes, focus trap/Esc/backdrop/Close/focus restore, live
  CSS variables, theme `data-theme` apply + persistence, persistence
  failure/clear, format without dirty/history),
  `frontend/e2e/preferences.spec.ts` (menu/shortcut, live scaling + rendered row
  height, linearized Save As single-line + trailing newline, indented default,
  seeded/bootstrap load with dark theme, malformed warning, live
  System/Light/Dark switching with OS media changes), Go
  `internal/docsvc/preferences_test.go` (missing/roundtrip/0600/0700/invalid
  UTF-8/temp cleanup), and a sixth Firefox restore acceptance case for
  linearized output.

## Firefox acceptance and packaging (Milestone 9)

- **Real Firefox restore acceptance (automated)**: `wails3 task test:firefox`
  (`frontend/scripts/m9-firefox-acceptance.mjs`) originally generated six representative
  saved outputs from the real example through the app pipeline (edit
  title/URI/tags, move bookmark, copy folder with rewritten
  `place:parent=<new-guid>` reference, separator-delimited folder sort, repaired
  document, linearized single-line save) and restores each into a fresh
  disposable headless Firefox profile via Marionette chrome APIs
  (`BookmarkJSONUtils.importFromFile(..., {replace:true})`), exports Firefox's
  tree and verifies all semantics/counts/order/identities. All six original cases passed on
  Firefox 162.0.2 on Fedora 45 (5,190–5,195 nodes round-tripped; results and
  known Firefox export timestamp-order quirk documented in
  [docs/m9-acceptance.md](docs/m9-acceptance.md)).
- **Packaging smoke**: Linux `.deb`, `.rpm` and Arch `.pkg.tar.zst` packages
  built with nfpm and inspected (payload, dependencies, metadata, icons/desktop
  entry; SHA-256 recorded with concrete maintainer/vendor). Linux AppImage built
  with `wails3 task linux:create:appimage` after approval of the one-time
  linuxdeploy download: `bin/FBM-x86_64.AppImage` (103 MB, SHA-256
  `8176705afc5107090f7873be56e16fc2ac01cda359580a91341d2bb500c79d95`; rebuilt
  after the Preferences/Slate & Indigo UI refresh; runtime verified via
  `--appimage-version`; details in
  [docs/m9-acceptance.md](docs/m9-acceptance.md)). Windows `bin/FBM.exe`
  cross-build (CGO-free) and unsigned macOS `bin/FBM.app` bundle cross-build
  (purego) succeeded; NSIS/MSIX and macOS signing/notarization require their
  native tooling (documented exact commands).
- **Signing/notarization and manual checklist**:
  [docs/m9-acceptance.md](docs/m9-acceptance.md) documents Linux GPG package
  signing, Windows Authenticode/NSIS/MSIX signing, macOS Developer ID codesign +
  notarytool + stapling, and the cross-OS manual smoke checklist covering native
  dialogs/file lifecycle prompts, shortcut modifiers, real-WebView pointer DnD
  (hover-expand, auto-scroll, cross-pane, copy modifiers, invalid
  cursor/D14/Esc), packaging install/run and 20k-node/real-data performance.

## File lifecycle and wiring (Milestone 8)

- **Go file shell (`internal/docsvc`)**: added `ChooseSavePath(defaultName)`
  native Save As dialog, `SaveDocument(SaveRequest)` with full fingerprint
  verification (size/mtime/SHA-256) against the expected load/last-save
  fingerprint, explicit conflict responses (`external-change`, `target-exists`)
  before any write/backup, a **mandatory unique timestamped backup**
  (`<name>.backup-<UTC timestamp>`, collision-suffixed with `-1`, …) created
  once per session/target before the first overwrite (backup failure aborts and
  leaves the original untouched), and atomic temp → fsync → rename →
  directory-fsync writes with `CommittedWriteError`/`SavedFile.warning`
  post-commit semantics. Save As uses `isSaveAs` to reset the target's backup
  flag; new targets create no backup. UTF-8 validation and raw-byte transport
  remain intact. The main window installs a `WindowClosing` hook that cancels
  and emits `FBM:close-requested` so the frontend can prompt for unsaved
  changes; confirmed quit uses `Application.Quit` bypassing the hook.
- **FileProvider seam**: extended with `openPath`, `chooseSavePath`, and
  `saveDocument` (plus reload support), implemented by the real Wails binding
  and an in-memory fake virtual disk. The fake mirrors fingerprint checks,
  target-conflict/overwrite confirmations, timestamped backup records, Save As
  flag reset and external-change simulation
  (`window.__FBM_FAKE__.writeExternalContent/readFile/setNextSavePath`), while
  legacy `saveCopy`/`saveCopyToPath` remain for low-level compatibility.
- **Store lifecycle**: same-path Save validates pending editor state, builds the
  normalized candidate (`prepareSave`: indexes/no empty children → candidate
  validation → format-aware serialization (2-space indented by default,
  linearized when selected in Preferences) → output pre-scan), sends the
  expected fingerprint, updates path/fingerprint on success and marks the saved
  revision clean (`markHistorySaved`) so status-bar/title dirty markers clear
  and undo back past saved re-dirties; clean Save is a no-op and never calls the
  provider. Save As always serializes and writes (even clean) through the chosen
  path, creates no backup for new files, requires overwrite confirmation +
  backup for existing targets, updates `filePath`/fingerprint, marks clean and
  surfaces committed-write warnings. Save errors keep dirty state and leave the
  original intact. Pending valid editor drafts enable Save and are committed on
  blur before the save click; invalid drafts disable Save/Save As and Save
  attempts focus the offending field.
- **Conflict and unsaved prompts**: `SaveConflictDialog` handles external-change
  conflicts (Reload from disk / Overwrite anyway / Cancel) and existing-target
  overwrites (Overwrite anyway creates backup first / Cancel), with focus
  trapping, Escape/backdrop cancel and fingerprint summary. `UnsavedDialog`
  handles dirty Open/Quit/native-close requests with Save / Discard / Cancel;
  Save performs the same-path save (including conflict flow) and then resumes
  Open/Quit, Discard proceeds, Cancel preserves the document; Save is disabled
  when the document cannot be saved (repair mode/errors/pending invalid). Native
  close requests are subscribed through `onCloseRequested`.
- **Wiring**: File menu/toolbar Save and Save As now dispatch the real
  `saveDocument` / `saveAsCopy` commands; Open/Quit route through unsaved
  prompts; window title basename + `●` dirty marker and status-bar Modified
  marker reflect saved-revision state; status messages report `Saved <path>`,
  `Saved 2-space indented copy to <path>` / `Saved linearized copy to <path>`,
  warnings and errors. About dialog remains wired, compressed input stays
  rejected via the load pipeline.
- **Tests**: Go `internal/docsvc/save_test.go` covers backup-once semantics,
  external-change conflict/confirmed overwrite, Save As existing-target
  confirmation/backup/flag reset, new-target no-backup then backup,
  backup-failure abort, unique timestamp collision suffixes and
  missing-expected-file conflict. Frontend store/commands/AppShell tests cover
  save tracking, conflicts/reload/overwrite, Save As overwrite/cancel, service
  failure, dirty prompts, pending drafts and focus. Playwright
  `e2e/fileLifecycle.spec.ts` covers same-path Save + backup + external
  change/reload, Save As overwrite/backup/flag reset and dirty Open prompt save
  flow (220 Vitest tests / 19 files; 15 Playwright tests total).

## Editing, validation and repair (Milestone 7)

- **Inspector property editing (§10.2)**: single-selection inspector now edits
  `title` (bookmark/folder), `uri` (bookmark) and `tags` (bookmark) while
  keeping separators, built-in roots, opaque nodes and read-only extra-root
  subtrees read-only with explanatory notes. Managed
  type/timestamp/root/children fields, collapsible Advanced
  (`guid`/`id`/`index`) and Extra fields (preserved unknown fields + `iconUri`)
  remain read-only. `title` is never trimmed; `uri` shows inline
  scheme/whitespace errors plus soft warnings for unusual schemes and the
  `place:` advanced-query note; soft title warning above 4096 chars.
- **Commit/revert and validation**: edits commit on blur or Enter and revert on
  Esc; inline error/warning elements (`role="alert"` / `role="status"`) show
  live validation and block invalid commits. A single field change on one node
  is one undoable command (`Edit title` / `Edit URI` / `Edit tags`) touching
  node + direct parent `lastModified` (clamped ≥ `dateAdded`); unchanged commits
  are no-ops with no history/timestamps. Invalid pending drafts set
  `pendingEditorError`, disabling Save/Save As until fixed/reverted, and Save As
  aborts with a focus-field request if invoked directly.
- **Tag chip editor** (`ui/InspectorFields.tsx`): chips display canonical
  ascending code-point order; Enter adds/commits, comma adds to the draft,
  Backspace removes the last draft chip, clicking × removes, blur/Enter commits
  the draft (one command), Esc reverts the draft and input; tags are trimmed,
  duplicates/empty/comma/>100-code-point tags rejected inline, internal spaces
  allowed, and removing all chips deletes the `tags` key. A `<datalist>`
  autocomplete is populated from the document's tag vocabulary via the schema
  adapter (`collectDocumentTagVocabulary`).
- **Validation/repair UX (§11)**: `ui/RepairPanel.tsx` replaces the placeholder
  for error documents: header/summary, expandable RawDocument occurrence tree
  (every occurrence addressable, malformed child slots visible, error badges,
  keyboard expand/collapse/selection), and an issue list with error/warning
  details plus **Inspect** buttons that reveal/select the owning occurrence.
  `ui/RepairInspector.tsx` shows the selected occurrence's raw fields with the
  same inline-validated title/uri/tags editors and explicit repair offers
  (`description`, `changeSummary`, Apply) for that occurrence; unfixable
  occurrences clearly show read-only/no-offer reasons.
- **Repair operations and history**: store actions apply explicit offers via
  pure `applyRepair` (fresh guids/ids from the raw high-water mark) and targeted
  field edits via `applyRawFieldEdit` (`title`/`uri`/`tags`, read-only/kind
  guards), pushing a repair-history entry each time and updating the persistent
  error count. Ctrl/Cmd+Z / Ctrl/Cmd+Shift+Z undo/redo repair actions through
  `history.undo`/`history.redo` while structural mutations, clipboard/sort and
  Save/Save As stay disabled. When the last error clears, the raw document is
  projected into `DocumentState`, repair history/clipboard reset, and the normal
  dual-pane editing UI takes over with the file metadata preserved. The
  status-bar validation badge still opens the read-only validation issue panel
  for warnings/errors.
- **Tests**: store tests for field edits, warnings/no-ops/no-op tags deletion,
  pending-error Save As block, explicit/idempotent raw edits, repair undo/redo
  and projection; AppShell component tests for Esc/Enter/blur editing, inline
  URI errors/warnings, tag chips
  (add/comma/backspace/remove/duplicate/delete-all/order), pending Save As
  disable, repair occurrence tree expand/collapse, targeted raw URI editing,
  offers, repair undo/redo and projection; Playwright `e2e/editing.spec.ts`
  covering full editing + Save As payload + dirty tracking and
  repair-through-projection; total 212 Vitest tests / 19 files and 12 Playwright
  tests including earlier milestones.

## Folder sorting and context menu (Milestone 6)

> Historical note: Milestone 12 expanded this menu to non-folder rows and
> introduced uniform originating-pane focus/active behavior. Folder-only menu,
> leaf-suppression, and previous active-pane statements below describe the
> original milestone, not current behavior; see Milestone 12 above.

- **In-app context menu (§7.1)**: custom DOM `ui/ContextMenu.tsx` anchored at
  pointer coordinates for right-click or below/beside the focused row for
  keyboard activation; `Shift+F10` and the `Menu`/ContextMenu key dispatch
  `contextMenu.open` on the focused folder row. It has `role="menu"` /
  `role="menuitem"`, focuses the first enabled item, supports arrow/Home/End
  focus, closes on outside pointer-down or Escape/Tab, and restores focus to the
  active pane's tree. The default webview context menu is suppressed on tree
  rows only (never inside text inputs); right-click highlights the target row
  (`context-target`) without changing selection, cursor, or active pane.
  Non-folder rows open no in-app menu.
- **Command availability**: the single MVP item **Sort by title** targets the
  clicked folder explicitly (not the active selection). It is rendered disabled
  when no separator-delimited section has at least two members, for read-only
  extra root-level folders, and for folders without sortable content; non-folder
  rows never expose it.
- **Sorting semantics**: `sortFolder` / `sortFolderChildren` operate on the
  folder's direct children only; separator rows (`kind === "separator"`) stay
  fixed at their existing indices and split children into independent sections;
  within each section **folders sort first**, followed by non-folder nodes, each
  group sorted stably ascending by raw title using locale-aware, numeric,
  case/accent-insensitive `Intl.Collator` (Firefox-like folder-first ordering);
  no child crosses a separator. Built-in roots are sortable (their contents are
  editable) while built-in/root/extra-root guards remain. Only the folder and
  children whose index changed get `lastModified = now` (clamped ≥ `dateAdded`);
  already-sorted/unsortable folders are no-ops with no history entry, no dirty
  change and no timestamp change.
- **Store/UI integration**: sorting commits one undoable `Sort` history entry,
  preserves selections/cursors by guid in both panes and expanded sets
  unchanged, reconciles cut-clipboard validity, updates dirty tracking, and
  reports `Sorted '<folder>' — N items in M sections` in the status bar (no-op
  reports `Already sorted`; invalid targets report `Sort failed: …`). Undo/redo
  restores the exact previous order and timestamps; status bar counts/title
  dirty markers update normally.
- **Tests**: Vitest coverage for availability
  (`canSortFolder`/`hasSortableSection`), store sorting/context-menu
  state/guards/no-op/undo/redo/view preservation, command availability and
  component context-menu interactions (right-click target highlight, disabled
  item, Shift+F10 focus/Escape, outside click, leaf suppression). Playwright
  `e2e/sorting.spec.ts` loads the rich fixture via the fake provider's
  browser-test sample hook (`window.__FBM_FAKE_SAMPLE__`), sorts the Bookmarks
  Menu across separators with both panes selected, checks
  separator/selection/cursor preservation, undo/redo, dirty marker, Shift+F10
  Enter activation, disabled item, outside close and leaf right-click
  suppression (10 Playwright tests total).

## Clipboard and undo/redo (Milestone 5)

- **Keyboard-first clipboard commands (§6/§7/§9)**: Ctrl/Cmd+X (cut), Ctrl/Cmd+C
  (copy) and Ctrl/Cmd+V (paste) dispatch through the command dispatcher; per
  §10.1 there is still no Edit menu or toolbar clipboard buttons. Cut/copy act
  on the active pane's pruned selection (built-ins and read-only extra roots
  excluded) and are disabled for empty/built-in-only selections or in repair
  mode; paste is cursor-based (focused folder row itself, otherwise its parent
  folder) and disabled with no cursor, no valid target, empty clipboard or stale
  cut clipboard.
- **Internal clipboard semantics**: cut stores live ids + parent ids and dims
  the payload rows (`.tree-row.cut`) in both panes without touching the
  document, history or dirty state; it survives unrelated edits but is
  invalidated/cleared on paste success, document open/repair, or whenever a cut
  node disappears or changes parent (including moves via DnD and undo/redo).
  Copy stores an immutable deep subtree snapshot at copy time that stays valid
  across edits, undo/redo and repeated pastes until replaced or the document
  changes. Paste errors leave the document untouched; D14/cycle rejections keep
  the clipboard and show `Paste failed: …` in the status bar.
- **Paste behavior**: copy paste materializes fresh guids/ids/timestamps via the
  operation environment and rewrites copied `place:` references; cut paste
  performs a live move preserving identities/timestamps/content. `nextId`
  remains a monotonic high-water mark outside history, so undo/redo never reuses
  ids. The destination parent auto-expands in the active pane and inserted/moved
  nodes are selected there (cursor on the first); the other pane is reconciled.
  Paste is one undoable command labelled `Paste`; no-op pastes create no history
  entry.
- **Undo/redo UI**: Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (plus Ctrl+Y on
  Windows/Linux) dispatch through the same keymap/dispatcher; availability
  follows history/future stacks. Undo/redo restore order, identities, timestamps
  and before/after pane selection/cursor (auto-expanding parents needed to
  reveal restored selection), show `Undo: …` / `Redo: …` statuses, and leave the
  clipboard's copy snapshot intact. Dirty state is derived from history revision
  vs saved revision: the status-bar **● Modified** marker and window-title dot
  appear after copy/cut-paste operations and clear when undoing back to the
  saved revision; redo or new actions mark dirty again, and new actions after
  undo truncate redo while continuing the id high-water mark. Opening another
  document or entering repair mode resets clipboard and history.
- **Tests**: Vitest model/command tests (`commands.test.ts`, clipboard/store
  suites) plus Playwright `e2e/clipboard.spec.ts` covering keyboard
  cut/copy/paste, cut dimming in both panes, persistent copy snapshots with
  fresh ids, cursor-based paste into expanded destinations, D14 paste failure,
  undo/redo selection/cursor restoration, title/dirty-marker lifecycle and
  document-open resets.

## Drag and drop (Milestone 4)

- **Pointer-event layer (§8)**: thin custom implementation in
  `frontend/src/dnd/TreeDndContext.tsx` and `dropZone.ts` using Pointer Events
  only (no native HTML5 `draggable`/`dragstart`/`dataTransfer`). A 4 px
  threshold starts a drag; a fixed preview follows the pointer with the source
  title, move/copy mode, item count and rejection reason; body cursor reflects
  `grabbing`/`copy`/`not-allowed`; insertion lines (`before`/`after`), folder
  `into` highlight and drag-source dimming provide feedback.
- **Resolution and guards**: all validity and index math comes from pure
  `resolveDrop(...)` in `model/dnd.ts`: row top/bottom edges insert before/after
  as siblings, folder middle (~40% of the row) targets `into` = append at end
  (collapsed folders are valid direct targets). Built-in roots are never drag
  sources and cannot be reordered or supplemented; cycle/self-drops,
  document-root/empty-area drops, read-only extra root-level nodes, non-folder
  `into` targets, depth limits and D14 (emptying a built-in root on move/cut)
  are rejected with no indicator; D14 appears as a visible reason in the preview
  and status bar. Rejected and no-op drops create no history entry and no
  timestamps.
- **Payloads and modifiers**: dragging a selected row uses the pruned topmost
  selection minus built-ins; pressing an unselected row selects it. Multi-drag
  preserves relative pre-order and shows a count badge. D12: move by default;
  hold **Ctrl** (Windows/Linux) or **Option/⌥** (macOS) to copy —
  pressing/releasing the modifier mid-drag re-resolves and updates the
  indicator/preview. Plain click on a multi-selected row collapses selection on
  pointer-up; Ctrl/Cmd-click on a selected row toggles off on click-up so
  Ctrl/Cmd-drag can start a copy.
- **Live interactions**: hovering a collapsed folder's `into` zone for 500 ms
  expands it view-only with a cancellable timer (cancels on leave, drop, Escape
  or drag cancel); near-edge pointer positions auto-scroll the pane under the
  pointer via `requestAnimationFrame` and re-evaluate targets. Cross-pane drops
  activate the destination pane, auto-expand the destination parent and select
  the moved/copied nodes there (cursor on the first); the source pane reconciles
  hidden/moved selection. Moves/copies are history entries with before/after
  pane focus so undo/redo restores order, selection and active pane. Escape,
  `pointercancel`, window blur or a stale pointer press cancels cleanly.
- **Keyboard parity**: Alt+↑/↓ reorders the active pane's pruned selection
  up/down within its folder (same-folder check, status messages at boundaries,
  timestamps, undo/redo). Clipboard shortcuts (Milestone 5) remain mapped but
  disabled.
- **Tests**: Vitest (`model/store.test.ts` DnD actions, `dnd/dropZone.test.ts`
  zone/modifier math) and six Playwright DnD specs covering pointer reorder +
  undo/redo, hover-expand timing/cancellation, cross-pane move, multi-select
  copy + Ctrl modifier + mid-drag toggling, D14 rejection/built-in
  non-drag/Escape/auto-scroll, keyboard reorder and mid-drag copy switching.

## Application shell and read-only tree UI (Milestone 3)

- **In-window shell (§10.1)**: accessible custom menu bar (File: Open…/Save/Save
  As…/Preferences…/Quit with separators before Preferences and Quit; Help:
  About) with roving focus, arrow/Enter/Escape navigation and shortcut hints;
  toolbar (Open/Save/Save As + About) with local inline SVG icons, tooltips and
  synchronized disabled states; workspace with two independent tree panes,
  resizable vertical splitter (drag, keyboard, double-click reset), right
  collapsible inspector sidebar whose width is resizable via a drag/keyboard
  handle (260–520px, dynamically capped so both tree panes keep ≥280px),
  single-line status bar, and About dialog (focus management, Esc/backdrop
  close), plus Preferences dialog (group boxes, live font/theme/save-format
  changes, focus trap/restore). The Slate & Indigo theme adds modern accents:
  accent line on the menu bar, tinted chrome, accent toolbar icons, rounded
  inset row selection with accent stripe, colored kind chips/badges, tinted tag
  chips, rounded controls and soft popover shadows/backdrop blur.
- **Expandable dual-pane trees**: both panes are full-tree views rooted at the
  document root (document root has no row; built-in folders and preserved
  extra/legacy root nodes are top-level rows), start collapsed, flatten visible
  rows in pre-order, and use fixed-height virtualization (default 26 px rows at
  the 14 px default font, scaling with the Preferences font-size preset +
  overscan) after the 20k benchmark. Rows show indentation, chevrons for
  non-empty containers, local kind icons, friendly built-in labels,
  separator/opaque badges, ellipsized titles with tooltips, selection tint,
  cursor ring and cut dimming.
- **Selection and keyboard foundation**: single/Ctrl-or-Cmd-toggle/Shift-range
  mouse selection, collapse reconciliation, cursor-vs-selection command targets,
  visible-row ordered selection, `keys/keymap.ts` single-source-of-truth
  shortcuts plus `model/commands.ts` command dispatcher. Keyboard supports
  arrows/Home/End/PgUp/PgDn, Shift extend, Ctrl/Cmd+Up/Down cursor-only
  movement, Left/Right/Enter expand-collapse-parent-child, Space toggle,
  Ctrl/Cmd+A, Esc clear, Tab/Shift+Tab pane switch, F2 focus title,
  Ctrl/Cmd+O/S/Shift+S and menu/toolbar command sync. Shortcuts for later
  milestones (edits) are mapped in the keymap but disabled until wired; reorder,
  clipboard and context-menu shortcuts are wired in Milestones 4–6.
- **Inspector sidebar**: open by default, collapsible via header control,
  reopens on single selection or F2 (focuses title field); width defaults to
  300px and can be resized by dragging its left handle (or
  ArrowLeft/ArrowRight/Home on the focused separator; double-click resets)
  within 260–520px, with a workspace-aware maximum that keeps both tree panes at
  least 280px wide; width is session-only. Shows editable fields for single
  selection (Milestone 7), managed fields with formatted dates/raw µs tooltips,
  built-in friendly root state, empty-folder placeholder, collapsible Advanced
  (guid/id/index) and Extra fields (preserved unknown fields/iconUri JSON
  preview); multi-selection shows "N items selected"; empty shows the select
  hint; repair mode shows the raw-occurrence repair inspector.
- **Status bar**: transient messages (auto-clear 5 s or on next action),
  persistent repair-mode indicator, file basename with full-path/size tooltip
  and Modified marker when dirty, memoized node counts
  (total/folders/bookmarks/separators), active-pane selection count, and a
  clickable validation badge opening a read-only validation issue panel. Repair
  documents open the raw-occurrence repair panel with targeted edits, explicit
  repair actions and repair undo/redo (Milestone 7).
- **File actions in the shell**: Open/Save/Save As/Quit are wired to the
  `FileProvider` file shell and lifecycle prompts; opening a CLI file path still
  opens automatically on startup (Milestone 8).
- **Benchmark** (`wails3 task bench:m3` / `cd frontend && npm run bench:m3`):
  see [docs/m3-benchmark.md](docs/m3-benchmark.md) — 20k nodes fully expanded in
  both panes (median of 3 samples): non-virtualized 7,107 ms render / 548 ms
  update / 154.2 MB heap; virtualized 105 ms render / 46 ms update / 74 DOM rows
  / +2.46 MB; 100-entry immutable-snapshot history retains ~37.6 MB and is kept
  for now. Re-measured after Milestone 4 (virtualized 112 ms / 43 ms / 74 rows /
  +2.54 MB; non-virtualized 7,868 ms / 612 ms / +179.7 MB): decisions unchanged.
- **Independent review remediation pass**: Wails provider bootstrap hardened
  (env/bridge/event detection), pre-scan unsafe decimal/exponent fail-closed +
  nesting guard, omitted opaque common/root/child-order validation added,
  invalid UTF-8 rejected in Go transport, Save As routed through `prepareSave`,
  repair lock/fixed-builtin guards, prototype-safe identity maps, depth-64
  load/mutation guard, Unicode tag length consistency, unknown-field
  option-collision fixes, cursor-only Left/Right selection preservation,
  view/history reconciliation, adapter/UI schema boundary cleanup with
  legacy-root labeling fix, empty macOS native menu, committed-write warning
  path, async open ordering, `.jsonlz4` path detection, SHA-256-only fake
  fingerprints, and reproducible benchmark assertions.
- The previous provisional slice and temporary DnD spike panel were removed when
  the real shell landed; the DnD decision record remains in
  [docs/dnd-spike.md](docs/dnd-spike.md).

## Places schema and model layer (Milestone 2)

- `frontend/src/schema/places/` is the only module that knows the Places JSON
  shape:
  - `prescan.ts`: single-pass raw-text pre-scan before `JSON.parse`; fails
    closed on duplicate object keys (decoded-key equality) and integer-valued
    number tokens outside ±(2^53−1) / non-finite values, with JSON Pointer +
    line/column.
  - `raw.ts`: `RawDocument` occurrence tree (`occ-N` per object occurrence,
    including duplicate guids, missing guids and malformed `children`) keeping
    original objects/child arrays as-is; compressed `mozLz40\0` detection.
  - `validate.ts`: error/warning validation against the full Places profile
    (built-in roots, field inventory, types/typeCodes, indexes, timestamps,
    tags/URIs, unknown fields, opaque nodes, lenient legacy/extra root nodes,
    safe-number defense in depth) with explicit repair offers.
  - `repair.ts`: pure, undo-friendly explicit repair actions on raw occurrences
    (synthesize/regenerate guid/id, fix typeCode, set root markers, omit `[]`,
    reorder by index/re-index by array order, canonicalize tags, remove
    malformed children) and targeted field edits; nothing silently rewritten.
  - `adapter.ts`: `loadPlacesBackup` pipeline (compressed → pre-scan → parse →
    validate → project or repair), `projectToDocument` to the guid-keyed
    `DocumentState`, kind/display-name/children/field-descriptor hooks,
    `normalizeContainer`, `touch`, identity hooks and `rewriteCopiedReferences`.
  - `serialize.ts`: normalized save candidate (index = position, omit empty
    `children`), default 2-space indented UTF-8 text with trailing newline or
    optional linearized single-line output, and `prepareSave`
    candidate-validation + output pre-scan sanity pipeline.
- `frontend/src/model/`: pure normalized-model helpers:
  - `operations.ts`: move/reorder/reparent, copy subtrees with fresh
    guids/ids/timestamps + deep-cloned unknown fields + `place:parent=`
    rewriting, edit title/uri/tags with validation, D14/built-in/cycle guards,
    no-op handling.
  - `sort.ts`: separator-delimited stable section sorting with injectable
    `Intl.Collator`, timestamps and undo semantics.
  - `dnd.ts`: pure `resolveDrop` (before/after/into zones, modifiers, D14,
    cycles, no-op detection).
  - `selection.ts`, `clipboard.ts`, `history.ts`: selection pruning/payloads,
    cursor-vs-selection command targets, collapse reconciliation, cut/copy
    clipboard snapshots and staleness, immutable-snapshot undo/redo with saved
    revision and monotonic `nextId` high-water mark.
- Unit/component tests cover pre-scan, occurrence parsing, validation, repair
  actions, projection/serialization of the real example (loaded read-only: 5,190
  nodes, 0 errors, root index-gap warning), operation guards, copy references,
  sorting, `resolveDrop`, selection/clipboard, undo/redo, keymap, store and
  shell interactions (Vitest: 19 files, 220 tests).
