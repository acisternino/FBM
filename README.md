# fbm

A cross-platform desktop utility for editing **Firefox Places bookmarks-backup JSON files** (`bookmarks-YYYY-MM-DD.json`) through a classical, keyboard-first dual-pane tree interface.

> **Status:** Milestone 3 complete + independent-review remediation pass applied (awaiting user review) — classical minimal application shell and read-only dual-pane tree UI over the Milestone 2 Places/model layers, with 20k-node benchmark virtualization enabled. Editing, DnD, clipboard/sort wiring and repair UI arrive in Milestones 4–7.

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

## Application shell and read-only tree UI (Milestone 3)

- **In-window shell (§10.1)**: accessible custom menu bar (File: Open…/Save/Save As…/Quit; Help: About) with roving focus, arrow/Enter/Escape navigation and shortcut hints; toolbar (Open/Save/Save As + About) with local inline SVG icons, tooltips and synchronized disabled states; workspace with two independent tree panes, resizable vertical splitter (drag, keyboard, double-click reset), right collapsible inspector sidebar, single-line status bar, and About dialog (focus management, Esc/backdrop close).
- **Expandable dual-pane trees**: both panes are full-tree views rooted at the document root (document root has no row; built-in folders and preserved extra/legacy root nodes are top-level rows), start collapsed, flatten visible rows in pre-order, and use fixed-height virtualization (24 px rows + overscan) after the 20k benchmark. Rows show indentation, chevrons for non-empty containers, local kind icons, friendly built-in labels, separator/opaque badges, ellipsized titles with tooltips, selection tint, cursor ring and cut dimming.
- **Selection and keyboard foundation**: single/Ctrl-or-Cmd-toggle/Shift-range mouse selection, collapse reconciliation, cursor-vs-selection command targets, visible-row ordered selection, `keys/keymap.ts` single-source-of-truth shortcuts plus `model/commands.ts` command dispatcher. Keyboard supports arrows/Home/End/PgUp/PgDn, Shift extend, Ctrl/Cmd+Up/Down cursor-only movement, Left/Right/Enter expand-collapse-parent-child, Space toggle, Ctrl/Cmd+A, Esc clear, Tab/Shift+Tab pane switch, F2 focus title, Ctrl/Cmd+O/S/Shift+S and menu/toolbar command sync. Shortcuts reserved for later milestones (clipboard, undo UI, reorder, context menu, edits) are mapped in the keymap but disabled until wired.
- **Inspector shell (read-only)**: open by default, collapsible via header control, reopens on single selection or F2 (focuses title field). Shows editable-field placeholders (read-only until Milestone 7), managed fields with formatted dates/raw µs tooltips, built-in friendly root state, empty-folder placeholder, collapsible Advanced (guid/id/index) and Extra fields (preserved unknown fields/iconUri JSON preview); multi-selection shows "N items selected"; empty shows the select hint.
- **Status bar**: transient messages (auto-clear 5 s or on next action), persistent repair-mode indicator, file basename with full-path/size tooltip and Modified marker when dirty, memoized node counts (total/folders/bookmarks/separators), active-pane selection count, and a clickable validation badge opening a read-only validation panel. Repair documents open in a read-only repair placeholder listing errors (full repair UI in Milestone 7).
- **File actions in the shell**: Open uses the `FileProvider` seam and the Milestone 2 load pipeline; Save stays disabled while clean (same-path lifecycle in Milestone 8); Save As writes the normalized 2-space indented UTF-8 document through the existing atomic Go/fake service. Opening a CLI file path still opens it automatically on startup.
- **Benchmark** (`wails3 task bench:m3` / `cd frontend && npm run bench:m3`): see [docs/m3-benchmark.md](docs/m3-benchmark.md) — 20k nodes fully expanded in both panes (median of 3 samples): non-virtualized 7,107 ms render / 548 ms update / 154.2 MB heap; virtualized 105 ms render / 46 ms update / 74 DOM rows / +2.46 MB; 100-entry immutable-snapshot history retains ~37.6 MB and is kept for now.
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
- Unit/component tests cover pre-scan, occurrence parsing, validation, repair actions, projection/serialization of the real example (loaded read-only: 5,190 nodes, 0 errors, root index-gap warning), operation guards, copy references, sorting, `resolveDrop`, selection/clipboard, undo/redo, keymap, store and shell interactions (Vitest: 17 files, 178 tests).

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
