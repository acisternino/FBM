# fbm

A cross-platform desktop utility for editing **Firefox Places bookmarks-backup JSON files** (`bookmarks-YYYY-MM-DD.json`) through a classical, keyboard-first dual-pane tree interface.

> **Status:** Milestone 6 complete (folder sorting and context menu; awaiting user review) — classical minimal application shell, read-only dual-pane tree UI with virtualization, pointer-event drag-and-drop, internal cut/copy/paste with undo/redo, and separator-delimited folder sorting via an in-app context menu over the Milestone 2 Places/model layers. Editing/repair UX and file lifecycle arrive in Milestones 7–9.

## What it will do

- Open uncompressed Firefox Places bookmarks backups (`.json`; compressed `.jsonlz4` is detected and rejected with a clear message).
- Show the same tree in two independent, expandable panes with multi-selection and pointer-based drag-and-drop within and between panes.
- Copy, move, reorder and edit bookmarks, folders and separators; undo/redo everything.
- Edit only `title`, `uri`, and `tags`; all other fields are managed automatically.
- Sort a folder's direct children by title, independently within each section delimited by separator nodes.
- Load damaged documents in a repair mode (inspect, targeted fixes, explicit repairs; nothing silently rewritten).
- Save Firefox-loadable, 2-space indented UTF-8 JSON atomically, with a mandatory timestamped backup before overwriting and preservation of unknown fields.

Target platforms: Windows, macOS, Linux (no mobile).

## Stack

- **Wails v3** (Go 1.26+ backend, system WebView), pinned to v3.2.0
- **React + TypeScript + Vite**
- Zustand + Immer, pointer-event drag-and-drop (thin custom pointer layer chosen by the Milestone 1 spike, see [docs/dnd-spike.md](docs/dnd-spike.md)), Zod
- Vitest, React Testing Library, Playwright, Go tests

## Folder sorting and context menu (Milestone 6)

- **In-app context menu (§7.1)**: custom DOM `ui/ContextMenu.tsx` anchored at pointer coordinates for right-click or below/beside the focused row for keyboard activation; `Shift+F10` and the `Menu`/ContextMenu key dispatch `contextMenu.open` on the focused folder row. It has `role="menu"` / `role="menuitem"`, focuses the first enabled item, supports arrow/Home/End focus, closes on outside pointer-down or Escape/Tab, and restores focus to the active pane's tree. The default webview context menu is suppressed on tree rows only (never inside text inputs); right-click highlights the target row (`context-target`) without changing selection, cursor, or active pane. Non-folder rows open no in-app menu.
- **Command availability**: the single MVP item **Sort by title** targets the clicked folder explicitly (not the active selection). It is rendered disabled when no separator-delimited section has at least two members, for read-only extra root-level folders, and for folders without sortable content; non-folder rows never expose it.
- **Sorting semantics**: `sortFolder` / `sortFolderChildren` operate on the folder's direct children only; separator rows (`kind === "separator"`) stay fixed at their existing indices and split children into independent sections; within each section **folders sort first**, followed by non-folder nodes, each group sorted stably ascending by raw title using locale-aware, numeric, case/accent-insensitive `Intl.Collator` (Firefox-like folder-first ordering); no child crosses a separator. Built-in roots are sortable (their contents are editable) while built-in/root/extra-root guards remain. Only the folder and children whose index changed get `lastModified = now` (clamped ≥ `dateAdded`); already-sorted/unsortable folders are no-ops with no history entry, no dirty change and no timestamp change.
- **Store/UI integration**: sorting commits one undoable `Sort` history entry, preserves selections/cursors by guid in both panes and expanded sets unchanged, reconciles cut-clipboard validity, updates dirty tracking, and reports `Sorted '<folder>' — N items in M sections` in the status bar (no-op reports `Already sorted`; invalid targets report `Sort failed: …`). Undo/redo restores the exact previous order and timestamps; status bar counts/title dirty markers update normally.
- **Tests**: Vitest coverage for availability (`canSortFolder`/`hasSortableSection`), store sorting/context-menu state/guards/no-op/undo/redo/view preservation, command availability and component context-menu interactions (right-click target highlight, disabled item, Shift+F10 focus/Escape, outside click, leaf suppression). Playwright `e2e/sorting.spec.ts` loads the rich fixture via the fake provider's browser-test sample hook (`window.__FBM_FAKE_SAMPLE__`), sorts the Bookmarks Menu across separators with both panes selected, checks separator/selection/cursor preservation, undo/redo, dirty marker, Shift+F10 Enter activation, disabled item, outside close and leaf right-click suppression (10 Playwright tests total).

## Clipboard and undo/redo (Milestone 5)

- **Keyboard-first clipboard commands (§6/§7/§9)**: Ctrl/Cmd+X (cut), Ctrl/Cmd+C (copy) and Ctrl/Cmd+V (paste) dispatch through the command dispatcher; per §10.1 there is still no Edit menu or toolbar clipboard buttons. Cut/copy act on the active pane's pruned selection (built-ins and read-only extra roots excluded) and are disabled for empty/built-in-only selections or in repair mode; paste is cursor-based (focused folder row itself, otherwise its parent folder) and disabled with no cursor, no valid target, empty clipboard or stale cut clipboard.
- **Internal clipboard semantics**: cut stores live ids + parent ids and dims the payload rows (`.tree-row.cut`) in both panes without touching the document, history or dirty state; it survives unrelated edits but is invalidated/cleared on paste success, document open/repair, or whenever a cut node disappears or changes parent (including moves via DnD and undo/redo). Copy stores an immutable deep subtree snapshot at copy time that stays valid across edits, undo/redo and repeated pastes until replaced or the document changes. Paste errors leave the document untouched; D14/cycle rejections keep the clipboard and show `Paste failed: …` in the status bar.
- **Paste behavior**: copy paste materializes fresh guids/ids/timestamps via the operation environment and rewrites copied `place:` references; cut paste performs a live move preserving identities/timestamps/content. `nextId` remains a monotonic high-water mark outside history, so undo/redo never reuses ids. The destination parent auto-expands in the active pane and inserted/moved nodes are selected there (cursor on the first); the other pane is reconciled. Paste is one undoable command labelled `Paste`; no-op pastes create no history entry.
- **Undo/redo UI**: Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (plus Ctrl+Y on Windows/Linux) dispatch through the same keymap/dispatcher; availability follows history/future stacks. Undo/redo restore order, identities, timestamps and before/after pane selection/cursor (auto-expanding parents needed to reveal restored selection), show `Undo: …` / `Redo: …` statuses, and leave the clipboard's copy snapshot intact. Dirty state is derived from history revision vs saved revision: the status-bar **● Modified** marker and window-title dot appear after copy/cut-paste operations and clear when undoing back to the saved revision; redo or new actions mark dirty again, and new actions after undo truncate redo while continuing the id high-water mark. Opening another document or entering repair mode resets clipboard and history.
- **Tests**: Vitest model/command tests (`commands.test.ts`, clipboard/store suites) plus Playwright `e2e/clipboard.spec.ts` covering keyboard cut/copy/paste, cut dimming in both panes, persistent copy snapshots with fresh ids, cursor-based paste into expanded destinations, D14 paste failure, undo/redo selection/cursor restoration, title/dirty-marker lifecycle and document-open resets.

## Drag and drop (Milestone 4)

- **Pointer-event layer (§8)**: thin custom implementation in `frontend/src/dnd/TreeDndContext.tsx` and `dropZone.ts` using Pointer Events only (no native HTML5 `draggable`/`dragstart`/`dataTransfer`). A 4 px threshold starts a drag; a fixed preview follows the pointer with the source title, move/copy mode, item count and rejection reason; body cursor reflects `grabbing`/`copy`/`not-allowed`; insertion lines (`before`/`after`), folder `into` highlight and drag-source dimming provide feedback.
- **Resolution and guards**: all validity and index math comes from pure `resolveDrop(...)` in `model/dnd.ts`: row top/bottom edges insert before/after as siblings, folder middle (~40% of the row) targets `into` = append at end (collapsed folders are valid direct targets). Built-in roots are never drag sources and cannot be reordered or supplemented; cycle/self-drops, document-root/empty-area drops, read-only extra root-level nodes, non-folder `into` targets, depth limits and D14 (emptying a built-in root on move/cut) are rejected with no indicator; D14 appears as a visible reason in the preview and status bar. Rejected and no-op drops create no history entry and no timestamps.
- **Payloads and modifiers**: dragging a selected row uses the pruned topmost selection minus built-ins; pressing an unselected row selects it. Multi-drag preserves relative pre-order and shows a count badge. D12: move by default; hold **Ctrl** (Windows/Linux) or **Option/⌥** (macOS) to copy — pressing/releasing the modifier mid-drag re-resolves and updates the indicator/preview. Plain click on a multi-selected row collapses selection on pointer-up; Ctrl/Cmd-click on a selected row toggles off on click-up so Ctrl/Cmd-drag can start a copy.
- **Live interactions**: hovering a collapsed folder's `into` zone for 500 ms expands it view-only with a cancellable timer (cancels on leave, drop, Escape or drag cancel); near-edge pointer positions auto-scroll the pane under the pointer via `requestAnimationFrame` and re-evaluate targets. Cross-pane drops activate the destination pane, auto-expand the destination parent and select the moved/copied nodes there (cursor on the first); the source pane reconciles hidden/moved selection. Moves/copies are history entries with before/after pane focus so undo/redo restores order, selection and active pane. Escape, `pointercancel`, window blur or a stale pointer press cancels cleanly.
- **Keyboard parity**: Alt+↑/↓ reorders the active pane's pruned selection up/down within its folder (same-folder check, status messages at boundaries, timestamps, undo/redo). Clipboard shortcuts (Milestone 5) remain mapped but disabled.
- **Tests**: Vitest (`model/store.test.ts` DnD actions, `dnd/dropZone.test.ts` zone/modifier math) and six Playwright DnD specs covering pointer reorder + undo/redo, hover-expand timing/cancellation, cross-pane move, multi-select copy + Ctrl modifier + mid-drag toggling, D14 rejection/built-in non-drag/Escape/auto-scroll, keyboard reorder and mid-drag copy switching.

## Application shell and read-only tree UI (Milestone 3)

- **In-window shell (§10.1)**: accessible custom menu bar (File: Open…/Save/Save As…/Quit; Help: About) with roving focus, arrow/Enter/Escape navigation and shortcut hints; toolbar (Open/Save/Save As + About) with local inline SVG icons, tooltips and synchronized disabled states; workspace with two independent tree panes, resizable vertical splitter (drag, keyboard, double-click reset), right collapsible inspector sidebar, single-line status bar, and About dialog (focus management, Esc/backdrop close).
- **Expandable dual-pane trees**: both panes are full-tree views rooted at the document root (document root has no row; built-in folders and preserved extra/legacy root nodes are top-level rows), start collapsed, flatten visible rows in pre-order, and use fixed-height virtualization (24 px rows + overscan) after the 20k benchmark. Rows show indentation, chevrons for non-empty containers, local kind icons, friendly built-in labels, separator/opaque badges, ellipsized titles with tooltips, selection tint, cursor ring and cut dimming.
- **Selection and keyboard foundation**: single/Ctrl-or-Cmd-toggle/Shift-range mouse selection, collapse reconciliation, cursor-vs-selection command targets, visible-row ordered selection, `keys/keymap.ts` single-source-of-truth shortcuts plus `model/commands.ts` command dispatcher. Keyboard supports arrows/Home/End/PgUp/PgDn, Shift extend, Ctrl/Cmd+Up/Down cursor-only movement, Left/Right/Enter expand-collapse-parent-child, Space toggle, Ctrl/Cmd+A, Esc clear, Tab/Shift+Tab pane switch, F2 focus title, Ctrl/Cmd+O/S/Shift+S and menu/toolbar command sync. Shortcuts for later milestones (edits) are mapped in the keymap but disabled until wired; reorder, clipboard and context-menu shortcuts are wired in Milestones 4–6.
- **Inspector shell (read-only)**: open by default, collapsible via header control, reopens on single selection or F2 (focuses title field). Shows editable-field placeholders (read-only until Milestone 7), managed fields with formatted dates/raw µs tooltips, built-in friendly root state, empty-folder placeholder, collapsible Advanced (guid/id/index) and Extra fields (preserved unknown fields/iconUri JSON preview); multi-selection shows "N items selected"; empty shows the select hint.
- **Status bar**: transient messages (auto-clear 5 s or on next action), persistent repair-mode indicator, file basename with full-path/size tooltip and Modified marker when dirty, memoized node counts (total/folders/bookmarks/separators), active-pane selection count, and a clickable validation badge opening a read-only validation panel. Repair documents open in a read-only repair placeholder listing errors (full repair UI in Milestone 7).
- **File actions in the shell**: Open uses the `FileProvider` seam and the Milestone 2 load pipeline; Save stays disabled while clean (same-path lifecycle in Milestone 8); Save As writes the normalized 2-space indented UTF-8 document through the existing atomic Go/fake service. Opening a CLI file path still opens it automatically on startup.
- **Benchmark** (`wails3 task bench:m3` / `cd frontend && npm run bench:m3`): see [docs/m3-benchmark.md](docs/m3-benchmark.md) — 20k nodes fully expanded in both panes (median of 3 samples): non-virtualized 7,107 ms render / 548 ms update / 154.2 MB heap; virtualized 105 ms render / 46 ms update / 74 DOM rows / +2.46 MB; 100-entry immutable-snapshot history retains ~37.6 MB and is kept for now. Re-measured after Milestone 4 (virtualized 112 ms / 43 ms / 74 rows / +2.54 MB; non-virtualized 7,868 ms / 612 ms / +179.7 MB): decisions unchanged.
- **Independent review remediation pass**: Wails provider bootstrap hardened (env/bridge/event detection), pre-scan unsafe decimal/exponent fail-closed + nesting guard, omitted opaque common/root/child-order validation added, invalid UTF-8 rejected in Go transport, Save As routed through `prepareSave`, repair lock/fixed-builtin guards, prototype-safe identity maps, depth-64 load/mutation guard, Unicode tag length consistency, unknown-field option-collision fixes, cursor-only Left/Right selection preservation, view/history reconciliation, adapter/UI schema boundary cleanup with legacy-root labeling fix, empty macOS native menu, committed-write warning path, async open ordering, `.jsonlz4` path detection, SHA-256-only fake fingerprints, and reproducible benchmark assertions.
- The previous provisional slice and temporary DnD spike panel were removed when the real shell landed; the DnD decision record remains in [docs/dnd-spike.md](docs/dnd-spike.md).

## Places schema and model layer (Milestone 2)

- `frontend/src/schema/places/` is the only module that knows the Places JSON shape:
  - `prescan.ts`: single-pass raw-text pre-scan before `JSON.parse`; fails closed on duplicate object keys (decoded-key equality) and integer-valued number tokens outside ±(2^53−1) / non-finite values, with JSON Pointer + line/column.
  - `raw.ts`: `RawDocument` occurrence tree (`occ-N` per object occurrence, including duplicate guids, missing guids and malformed `children`) keeping original objects/child arrays as-is; compressed `mozLz40\0` detection.
  - `validate.ts`: error/warning validation against the full Places profile (built-in roots, field inventory, types/typeCodes, indexes, timestamps, tags/URIs, unknown fields, opaque nodes, lenient legacy/extra root nodes, safe-number defense in depth) with explicit repair offers.
  - `repair.ts`: pure, undo-friendly explicit repair actions on raw occurrences (synthesize/regenerate guid/id, fix typeCode, set root markers, omit `[]`, reorder by index/re-index by array order, canonicalize tags, remove malformed children) and targeted field edits; nothing silently rewritten.
  - `adapter.ts`: `loadPlacesBackup` pipeline (compressed → pre-scan → parse → validate → project or repair), `projectToDocument` to the guid-keyed `DocumentState`, kind/display-name/children/field-descriptor hooks, `normalizeContainer`, `touch`, identity hooks and `rewriteCopiedReferences`.
  - `serialize.ts`: normalized save candidate (index = position, omit empty `children`), 2-space indented UTF-8 text with trailing newline, and `prepareSave` candidate-validation + output pre-scan sanity pipeline.
- `frontend/src/model/`: pure normalized-model helpers:
  - `operations.ts`: move/reorder/reparent, copy subtrees with fresh guids/ids/timestamps + deep-cloned unknown fields + `place:parent=` rewriting, edit title/uri/tags with validation, D14/built-in/cycle guards, no-op handling.
  - `sort.ts`: separator-delimited stable section sorting with injectable `Intl.Collator`, timestamps and undo semantics.
  - `dnd.ts`: pure `resolveDrop` (before/after/into zones, modifiers, D14, cycles, no-op detection).
  - `selection.ts`, `clipboard.ts`, `history.ts`: selection pruning/payloads, cursor-vs-selection command targets, collapse reconciliation, cut/copy clipboard snapshots and staleness, immutable-snapshot undo/redo with saved revision and monotonic `nextId` high-water mark.
- Unit/component tests cover pre-scan, occurrence parsing, validation, repair actions, projection/serialization of the real example (loaded read-only: 5,190 nodes, 0 errors, root index-gap warning), operation guards, copy references, sorting, `resolveDrop`, selection/clipboard, undo/redo, keymap, store and shell interactions (Vitest: 19 files, 205 tests).

## Development

Prerequisites: Go 1.26+, Node.js + npm, the Wails v3 CLI (`wails3`) on `PATH`, and platform WebView/build dependencies (see `wails3 doctor` and the Wails documentation: <https://wails.io>). On Linux: GTK4 + WebKitGTK 6.0.

```sh
wails3 doctor          # check host dependencies
wails3 task build      # production build -> bin/fbm (embeds frontend/dist)
wails3 task dev        # Wails dev mode (Vite dev server + app)
wails3 task test       # Go tests + Vitest unit/component tests
wails3 task test:frontend
wails3 task test:go
wails3 task typecheck
wails3 task test:e2e   # Playwright browser tests (uses system Chromium if present)
wails3 task bench:m3   # 20k-node two-pane benchmark in headless Chromium
```

Playwright is configured to use `/usr/bin/chromium-browser` when present, or `PLAYWRIGHT_CHROMIUM_EXECUTABLE`, so no browser download is required on this machine. WebKit browser tests would need `npx playwright install webkit` (downloads browser binaries). Real-WebView DnD and Firefox-restore acceptance checks remain manual/per-OS (plan §13).

## Documentation

- [Implementation plan](docs/implementation-plan.md) — the authoritative specification and milestones.
- [Milestone 1 DnD spike results](docs/dnd-spike.md) — real-WebView findings and chosen DnD approach.
- [AGENTS.md](AGENTS.md) — project rules for AI agents and contributors.

## License

TBD.
