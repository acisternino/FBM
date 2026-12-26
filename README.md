# fbm

A cross-platform desktop utility for editing **Firefox Places bookmarks-backup JSON files** (`bookmarks-YYYY-MM-DD.json`) through a classical, keyboard-first dual-pane tree interface.

> **Status:** Milestone 1 complete — Wails v3 scaffold, thin Go file shell, fake `FileProvider`, Vitest + Playwright harness, and a provisional vertical slice. The full editor is not usable yet; Milestone 2 starts the Places raw layer, pre-scan, adapter and model.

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
- A temporary `DnD spike` panel demonstrates the pointer-event layer against the real WebView; see [docs/dnd-spike.md](docs/dnd-spike.md). The provisional preview helpers in `frontend/src/schema/places/preview.ts` are replaced in Milestone 2.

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
