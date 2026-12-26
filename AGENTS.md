# AGENTS.md — fbm

Project guidance for AI agents and contributors. Read this file and `docs/implementation-plan.md` before making changes.

## Project

`fbm` is a cross-platform desktop editor for **Firefox Places bookmarks-backup JSON files**, resembling a classical dual-pane file manager. The authoritative specification is [`docs/implementation-plan.md`](docs/implementation-plan.md); read it in full before coding.

The example document used for manual inspection and test fixtures is `/home/andrea/Development/bookmarks-2026-12-26.json`. **Never modify it**; copy it to temporary directories when tests need a writable fixture.

## Current status

**Milestone 8 complete (file lifecycle core and wiring; awaiting user review).** Milestone 1 delivered the Wails v3.2.0 scaffold, thin Go `internal/docsvc` file shell (native dialogs, raw UTF-8 bytes, fingerprint, atomic Save As), `FileProvider` seam, Vitest/Playwright harness and pointer DnD spike decision (`docs/dnd-spike.md`). Milestone 2 added the Places schema layer (`frontend/src/schema/places/`) and pure model (`frontend/src/model/`) with fixture tests. Milestone 3 delivered the minimal shell (§10.1): custom menu bar/toolbar, dual expandable virtualized tree panes, resizable splitter, collapsible read-only inspector shell, status bar with validation panel, About dialog, keymap/command dispatcher, and 20k-node benchmark (`docs/m3-benchmark.md`, virtualization enabled, immutable-snapshot history kept); an independent review of Milestones 1–3 was remediated and approved. Milestone 4 added the custom pointer-event DnD layer (`frontend/src/dnd/`): `resolveDrop`-driven before/after/into drops, multi-drag pruning, hover-to-expand, edge auto-scroll, cross-pane move with destination activation/expansion/selection, Ctrl/Option copy modifier with mid-drag switching, indicators/preview/invalid reasons, D14/locked/cycle guards, undo/redo view restoration, and Alt+↑/↓ keyboard reorder. Milestone 5 wired the internal clipboard into the store/commands/UI: Ctrl/Cmd+X/C/V cut/copy/paste with cut dimming in both panes, immutable copy snapshots, cut staleness invalidation/reconciliation, cursor-based paste targets with auto-expanded destination/selection restoration, fresh identities from the history-independent `nextId` high-water mark, D14/cycle error feedback, undo/redo shortcuts with selection/cursor restoration, and saved-revision dirty marker/title tracking. Milestone 6 added the in-app context menu and folder sorting (§7.1): right-click/Shift+F10/Menu-key opening on folder rows with target highlight without changing selection, disabled sort availability when no separator-delimited section has ≥2 members, separator-fixed per-section folder-first stable collation, one undoable `Sort` command with folder/moved-child timestamps, preserved pane selections/cursors and expanded sets, status summary, and undo/redo restoration. Milestone 7 added editing, validation and repair UX (§10.2/§11): inline-validated title/URI/tags editors with chip editor/autocomplete and pending-error Save blocking, commit on blur/Enter + Esc revert, one undoable `Edit …` command per field change with node/parent timestamps, a raw-occurrence repair panel + raw inspector with expandable occurrence tree, issue inspection, targeted raw field edits and explicit repair offers, repair-mode undo/redo history, and automatic projection into the normal editor when the last error clears. Milestone 8 implemented the file lifecycle (§12): Go `ChooseSavePath`/`SaveDocument` with size/mtime/SHA-256 fingerprint verification, external-change/target-exists conflicts, mandatory unique timestamped backup once per session/target (abort on backup failure), atomic durable writes, Save As backup-flag reset, window-close hook; frontend save/save-as flows with normalized candidate validation/prescan, saved-revision clean marking, Save As overwrite confirmation, SaveConflictDialog (reload/overwrite/cancel), UnsavedDialog (save/discard/cancel for open/quit/native close), pending-draft handling and real menu/toolbar/status/title wiring. Next: Milestone 9 (§15) — Firefox restore acceptance + packaging. Do not proceed past Milestone 8 until the user reviews it.

## Working agreements

- Follow the plan. The decisions in §16 (`D0`–`D14`, `SORT`, `UI`) are settled product choices. Do not silently reopen or change them; flag only real inconsistencies or risks with evidence.
- Work one milestone at a time. Stop at each milestone boundary, run verification, commit, and report back for user review before continuing.
- Use **Conventional Commits** for every commit, e.g. `chore: scaffold Wails project`, `feat: add Places schema adapter`, `fix: ...`, `test: ...`, `docs: ...`. Keep commits focused.
- **Tooling requests:** the user is not a frontend specialist and some tools may be missing. Before installing system packages, global CLIs, browser binaries, or anything outside normal project-local dependencies, check what is available and ask the user with the exact command(s) needed. Do not install system dependencies silently. Node/npm project dependencies installed locally in the repo are fine.
- Keep `README.md`, this file, and `docs/implementation-plan.md` up to date as the project evolves (especially real build/test commands once the scaffold exists).
- No runtime network requests: bundle fonts/icons locally (inline SVGs); no CDN assets, no remote favicon fetching.

## Environment baseline (verified at bootstrap)

- Go 1.27.5, Node.js v24.22.3, npm 11.19.1, `wails3` v3.2.0 on `PATH`, git 2.98.0.
- Wails v3 requires Go 1.26+, Node/npm for the frontend, and on Linux GTK4 + WebKitGTK 6.0 (Ubuntu 24.04+/Debian 13+). Run `wails3 doctor` when in doubt.
- Project-local frontend dependencies are installed in `frontend/` (`npm install`); Playwright uses system `/usr/bin/chromium-browser` when present (override with `PLAYWRIGHT_CHROMIUM_EXECUTABLE`). Playwright WebKit binaries are not installed; ask before downloading browser binaries.
- Local verification commands: `wails3 task build`, `wails3 task test`, `wails3 task test:e2e`, `wails3 task typecheck`.

## Architecture guardrails

- **Frontend owns the interactive document:** normalized tree store, selection, clipboard, undo/redo, drag-and-drop, validation, repair, editing. Go is a thin file shell only.
- **Go never decodes/re-encodes the document for business logic.** It transports raw UTF-8 bytes, shows native open/save dialogs, performs atomic save (temp → fsync → rename), mandatory unique timestamped backup before first overwrite per session/target, and SHA-256 + size/mtime fingerprint checks.
- **Schema boundary:** `frontend/src/schema/places/` is the only code that knows the JSON shape. Pipeline: raw-text pre-scan (`prescan.ts`, fail-closed on duplicate keys / unsafe integer tokens) → `JSON.parse` → `RawDocument` occurrence tree → validation/repair → project to `DocumentState`.
- **Drag-and-drop:** pointer-event based (dnd-kit `PointerSensor` or thin custom pointer layer), never native HTML5 DnD. Drop logic is the pure `resolveDrop(...)` function.
- **UI:** classical minimal in-window shell (§10.1): custom menu bar, toolbar, two tree panes + resizable splitter, right collapsible inspector sidebar, single-line status bar; system light/dark via CSS variables; no native Wails application menu; no heavy component library.
- **Preserve data fidelity:** unknown fields are kept verbatim and deep-cloned on copy; built-in roots locked; `index` normalized on save; 2-space indented UTF-8 output; copy regenerates `guid`/`id` and rewrites `place:` references to copied guids.

## Verification

- Tests live alongside the code or under the paths in plan §14. Test types: Vitest (pre-scan, validation, model operations), React Testing Library (components/shell), Playwright against the fake `FileProvider` (DnD, keyboard, clipboard, sorting), `go test` (file service, atomic save, backup, fingerprint).
- Before claiming work is done: run the relevant tests and build, and state clearly what was run and what was not. Real-WebView drag-and-drop and Firefox-restore acceptance checks are manual/per-OS (plan §13).
- Do not weaken tests or skip hooks to make checks pass; report blockers instead.
