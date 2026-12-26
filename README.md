# fbm

A cross-platform desktop utility for editing **Firefox Places bookmarks-backup JSON files** (`bookmarks-YYYY-MM-DD.json`) through a classical, keyboard-first dual-pane tree interface.

> **Status:** Milestone 2 complete — Places raw layer, raw-text pre-scan, validation/repair planner, projection/serialization, and pure model operations (move/copy/edit/sort/resolveDrop), undo/redo, selection and clipboard helpers with unit tests. The full editor UI is still the Milestone 1 provisional vertical slice; Milestone 3 starts the application shell and read-only dual-pane tree UI.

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

## Milestone 1 vertical slice (provisional)

- Thin Go service (`internal/docsvc`) pins Wails v3.2.0, shows native Open/Save As dialogs, transports raw UTF-8 bytes, returns size/mtime/SHA-256 fingerprints, and writes Save As atomically (temp file in same directory → fsync → rename → directory fsync).
- The frontend talks to the shell through the `FileProvider` seam: `WailsFileProvider` in the real app, `FakeFileProvider` in browser tests.
- Opening a Places backup displays its path, fingerprint and raw node count (the example fixture shows **5,190** nodes). `Save copy…` writes a 2-space indented UTF-8 copy with a trailing newline.
- A CLI file-path argument opens that file on startup (read-only fixture workflow):
  `./bin/fbm /home/andrea/Development/bookmarks-2026-12-26.json`.
- A temporary `DnD spike` panel demonstrates the pointer-event layer against the real WebView; see [docs/dnd-spike.md](docs/dnd-spike.md).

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
- Unit tests cover pre-scan, occurrence parsing, validation, repair actions, projection/serialization of the real example (loaded read-only: 5,190 nodes, 0 errors, root index-gap warning), operation guards, copy references, sorting, `resolveDrop`, selection/clipboard and undo/redo (Vitest: 15 files, 132 tests).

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
```

Playwright is configured to use `/usr/bin/chromium-browser` when present, or `PLAYWRIGHT_CHROMIUM_EXECUTABLE`, so no browser download is required on this machine. WebKit browser tests would need `npx playwright install webkit` (downloads browser binaries). Real-WebView DnD and Firefox-restore acceptance checks remain manual/per-OS (plan §13).

## Documentation

- [Implementation plan](docs/implementation-plan.md) — the authoritative specification and milestones.
- [Milestone 1 DnD spike results](docs/dnd-spike.md) — real-WebView findings and chosen DnD approach.
- [AGENTS.md](AGENTS.md) — project rules for AI agents and contributors.

## License

TBD.
