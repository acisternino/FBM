# fbm

A cross-platform desktop utility for editing **Firefox Places bookmarks-backup JSON files** (`bookmarks-YYYY-MM-DD.json`) through a classical, keyboard-first dual-pane tree interface.

> **Status:** planning complete, implementation starting at Milestone 1. The application is not usable yet.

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

- **Wails v3** (Go 1.26+ backend, system WebView)
- **React + TypeScript + Vite**
- Zustand + Immer, pointer-event drag-and-drop, Zod
- Vitest, React Testing Library, Playwright, Go tests

## Documentation

- [Implementation plan](docs/implementation-plan.md) — the authoritative specification and milestones.
- [AGENTS.md](AGENTS.md) — project rules for AI agents and contributors.

## Development

Prerequisites: Go 1.26+, Node.js + npm, the Wails v3 CLI (`wails3`) on `PATH`, and platform WebView/build dependencies (see `wails3 doctor` and the Wails documentation: <https://wails.io>).

Exact build/test commands will be documented here once the project scaffold exists. Until then, follow the implementation plan.

## License

TBD.
