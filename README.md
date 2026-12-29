# Firefox Bookmark Manager (FBM)

**Firefox Bookmark Manager** (`FBM`) is a cross-platform desktop utility for
editing **Firefox Places bookmarks-backup JSON files**
(`bookmarks-YYYY-MM-DD.json`) through a classical, keyboard-first dual-pane tree
interface.

## What it does

- Opens uncompressed Firefox Places bookmarks backups (`.json`); compressed
  `.jsonlz4` backups are detected and rejected with a clear message.
- Shows the same tree in two independent, expandable panes with multi-selection
  and pointer-based drag-and-drop within and between panes.
- Copies, moves, reorders, deletes and edits bookmarks, folders and separators,
  with undo/redo for every change. Folder deletion removes the complete subtree;
  deletes of 10 or more nodes ask for confirmation.
- Edits only `title`, `uri` and `tags`; all other fields are managed
  automatically. Unknown fields are preserved on save.
- Sorts a folder's direct children by title through its context menu: within
  each section delimited by separators, folders come first and every group is
  sorted alphabetically without crossing separators.
- Opens HTTP(S) bookmarks in Firefox, inserts a separator below any clicked
  non-folder row, and creates an empty default folder inside any clicked folder
  through the shared context menu. These are the only approved node-creation
  commands and are fully undoable.
- Loads damaged documents in a repair mode (inspect, apply targeted fixes and
  explicit repairs; nothing is silently rewritten).
- Saves Firefox-loadable UTF-8 JSON atomically (2-space indented by default, or
  single-line linearized via Preferences), with a timestamped backup before
  overwriting.
- Ships Slate & Indigo light/dark themes and a modern but restrained UI with
  colored kind chips, tinted chrome and rounded controls.

Target platforms: Windows, macOS and Linux (no mobile).

**Status:** Early 0.3.0 preview. General node creation remains out of scope
except the approved **Add separator below** and **New folder inside** commands.
**Open in Firefox** supports HTTP(S) only—`place:` was disabled after a
real-Firefox compatibility spike. Real-WebView and per-OS packaging validation
is still in progress (see the [acceptance and release checklist](docs/m9-acceptance.md)).

## Screenshots

**Light theme**

![FBM dual-pane bookmark tree with the light Slate & Indigo theme](docs/images/fbm-light.png)

**Dark theme**

![FBM dual-pane bookmark tree with the dark Slate & Indigo theme](docs/images/fbm-dark.png)

## Preferences

Open **File → Preferences…** or press `Ctrl/Cmd+,`. Changes apply immediately
and are saved automatically; preferences never modify the bookmarks file or
mark it dirty.

- **Appearance**
  - **UI font size**: Small (12 px), Compact (13 px), Default (14 px), Large
    (16 px), Extra large (18 px).
  - **Theme**: System (default), Light or Dark. *System* follows the OS
    light/dark appearance live and selects between the app's own **Slate &
    Indigo** light and dark palettes; it does not import OS accent or desktop
    theme colors. *Light* and *Dark* force the corresponding palette.
- **File saving**
  - **Indented (2 spaces)** (default) or **Linearized (single line)**. The
    choice applies to the next Save or Save As; changing it does not rewrite a
    clean file or mark the current document modified.

Preferences are stored per user as `FBM/preferences.json` in the OS config
directory (Linux `${XDG_CONFIG_HOME:-~/.config}`, macOS `~/Library/Application
Support`, Windows `%AppData%`).

## Keyboard shortcuts

`Ctrl/Cmd` means `Ctrl` on Windows/Linux and `Command` on macOS. While focus is
inside a text field, global shortcuts are inactive except `Enter` and `Esc`.

### File and general

| Action                                                          | Shortcut                                                        |
| --------------------------------------------------------------- | --------------------------------------------------------------- |
| Open…                                                           | `Ctrl/Cmd+O`                                                    |
| Save                                                            | `Ctrl/Cmd+S`                                                    |
| Save As…                                                        | `Ctrl/Cmd+Shift+S`                                              |
| Preferences…                                                    | `Ctrl/Cmd+,`                                                    |
| Undo                                                            | `Ctrl/Cmd+Z`                                                    |
| Redo                                                            | `Ctrl/Cmd+Shift+Z` (or `Ctrl+Y` on Windows/Linux)               |
| Copy                                                            | `Ctrl/Cmd+C`                                                    |
| Cut                                                             | `Ctrl/Cmd+X`                                                    |
| Paste                                                           | `Ctrl/Cmd+V`                                                    |
| Select all visible rows in the active pane                      | `Ctrl/Cmd+A`                                                    |
| Clear selection                                                 | `Esc`                                                           |
| Edit properties of the single selected item (focus Title field) | `F2`                                                            |
| Delete the selection, or the cursor row when selection is empty | `Delete` (`Backspace` in a tree on macOS)                       |
| Open the context menu for the focused row                       | `Shift+F10` or `Menu` key                                       |
| Switch active pane                                              | `Tab` / `Shift+Tab`                                             |

Copy/Cut act on the active pane's selection. Paste targets the focused row's
folder (or the focused row's parent folder if it is a bookmark) and appends at
the end.

Delete acts on the active pane's operable selection; only an empty selection
falls back to the cursor row. Locked-only selections do nothing. Deleting a
folder removes its complete subtree, and deleting 10 or more distinct nodes
opens a Cancel-first confirmation dialog. Undo restores the exact nodes and
relevant tree focus/expansion. Surviving `place:` queries that reference removed
GUIDs are left unchanged and produce a non-blocking warning.

### Context-menu actions

Right-click a row, or focus it and press `Shift+F10` / the `Menu` key. Folder
rows offer:

- **New folder inside** — appends exactly one new empty folder titled
  `New folder` as the clicked folder's last child. There is no dialog or
  automatic title focus, and duplicate titles are allowed. Built-in root
  contents are valid destinations; the document root, read-only extra-root
  subtrees, stale/invisible targets, repair mode, and depth violations are
  rejected. It creates one undoable **Add folder** history entry, selects the
  new folder, opens the inspector, keeps focus on the tree, and activates the
  originating pane.
- **Sort by title** — sorts the clicked folder's direct children within
  separator-delimited sections, folders first.

Bookmark, separator, and opaque rows offer:

- **Open in Firefox** — opens the clicked bookmark's last committed HTTP(S) URI
  through the native Firefox launcher without saving or changing the document,
  history, selection, or dirty state. `place:`, `javascript:`, `data:`, `file:`,
  and custom schemes are disabled with an explanation. A real-Firefox 162.0.2
  spike opened HTTP(S) successfully but showed **Problem loading page** for both
  matching and missing `place:` queries, so smart queries are not launched; see
  [the compatibility record](docs/context-menu-feature-plan.md#8-firefox-compatibility-spike-and-scope-decision).
- **Add separator below** — inserts exactly one canonical separator immediately
  below the clicked non-folder row, including at the end or beside another
  separator. It assigns a fresh GUID/numeric ID and timestamps, updates the
  parent, and creates one undoable **Add separator** history entry. Locked
  targets and invalid/read-only parents are rejected.

Merely opening the menu does not change selection, cursor, or active pane.
Cancelling or invoking a command activates and focuses the originating pane;
Add separator and New folder inside select the inserted node there. Undo/redo
restores the supported previous selection/cursor/active-pane state and the
exact inserted identity on redo. Duplicate default folder titles are preserved
verbatim, empty folders omit `children` on save, and later inspector/F2
renaming is a separate undoable edit.

Firefox is auto-detected per OS. `FIREFOX_BIN` can override discovery with an
exact executable path or a bare name resolved on `PATH`; invalid overrides show
an error rather than opening another browser. Status **Firefox launch
requested** does not claim that navigation completed. Real-WebView and per-OS
launcher checks remain manual release tasks.

### Tree navigation and selection

| Action                                                                    | Shortcut                                                                  |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Move cursor                                                               | `↑` / `↓`, `Home` / `End`, `PgUp` / `PgDn`                                |
| Extend selection over visible rows                                        | `Shift` + the navigation keys above                                       |
| Move cursor without changing selection                                    | `Ctrl/Cmd+↑` / `Ctrl/Cmd+↓`                                               |
| Expand a collapsed folder, or move to its first child if already expanded | `→`                                                                       |
| Collapse an expanded folder, or move to its parent                        | `←`                                                                       |
| Toggle expand/collapse on the focused folder                              | `Enter`                                                                   |
| Toggle focused row in the selection                                       | `Space`                                                                   |
| Reorder selected rows within their common parent                          | `Alt+↑` / `Alt+↓`                                                         |

### Mouse, drag-and-drop and panels

| Action                                  | Input                                                                                                            |
| ----------------------------------------|------------------------------------------------------------------------------------------------------------------|
| Select one row                          | Click                                                                                                            |
| Toggle a row in the selection           | `Ctrl/Cmd` + click                                                                                               |
| Select a range of visible rows          | `Shift` + click                                                                                                  |
| Expand/collapse without selecting       | Click the chevron (or double-click a folder)                                                                     |
| Move selected rows                      | Drag; drop before/after a row or onto a folder to move into it                                                   |
| Copy instead of move while dragging     | Hold `Ctrl` (Windows/Linux) or `Option` (`⌥`, macOS); may be toggled mid-drag                                    |
| Cancel a drag                           | `Esc`                                                                                                            |
| Expand a collapsed folder during a drag | Hover over its "into" zone for about 0.5 s                                                                       |
| Auto-scroll while dragging              | Drag near the top/bottom edge of a pane                                                                          |
| Resize the two tree panes               | Drag the splitter, or focus it and use `←`/`→` (2% steps); `Home` or double-click resets 50/50                   |
| Resize the inspector sidebar            | Drag its left handle, or focus it and use `←`/`→` (16 px, `Shift` = 32 px); `Home` or double-click resets 300 px |

Built-in folder roots (Bookmarks Menu, Bookmarks Toolbar, Other Bookmarks,
Mobile Bookmarks) are locked as root-level nodes: they cannot be moved, copied,
reordered or deleted, and a move/cut/delete that would empty one is rejected.
Their contents can be edited, moved, copied, deleted, or receive newly created
separators/folders subject to that guard.

### Editing and the tag editor

| Action                        | Shortcut                      |
| ----------------------------- | ----------------------------- |
| Commit the current field      | `Enter` (or blur the field)   |
| Revert the current field edit | `Esc`                         |
| Add a tag in the Tags field   | `Enter` or `,` (comma)        |
| Remove the last draft tag     | `Backspace` in the tag input  |
| Remove an existing tag        | Click the `×` on its chip     |

A valid edited field is saved when you press `Save` even if it has not been
committed yet; an invalid field blocks `Save` and moves focus to the offending
field. Title and URI are validated inline; tags are canonicalized (trimmed,
deduplicated, sorted, max 100 characters each; spaces inside tags are allowed).

## Built with

- **Wails v3** (Go 1.26+ backend, native system WebView), pinned to v3.2.0
- **React + TypeScript + Vite**
- Zustand + Immer, custom pointer-event drag-and-drop, Zod
- Vitest, React Testing Library, Playwright and Go tests

## Development

Prerequisites: Go 1.26+, Node.js + npm, the Wails v3 CLI (`wails3`) on `PATH`,
and platform WebView/build dependencies (see `wails3 doctor` and the Wails
documentation: <https://wails.io>). On Linux: GTK4 + WebKitGTK 6.0. The
Makefile shortcuts additionally require `make`.

```sh
wails3 doctor             # check host dependencies
make help                 # list the Makefile targets
make build                # production build -> bin/FBM (embeds frontend/dist)
make dev                  # Wails dev mode (Vite dev server + app)
make test                 # Go tests + Vitest unit/component tests
make typecheck
make test-e2e             # Playwright Chromium tests (system Chromium if present)
make test-firefox         # real Firefox restore acceptance (disposable profiles)
make package              # host platform packaging (Linux includes AppImage)
make sync-version         # update generated metadata from VERSION
make check-version        # verify metadata against VERSION without writing
make appimage             # Linux only; create just the AppImage (may download tools)
make dmg                  # macOS only; create the .app and styled DMG
make check                # check-version + typecheck + test + test-e2e
wails3 task bench:m3      # 20k-node two-pane benchmark in headless Chromium
```

The top-level `Makefile` is a thin wrapper around `Taskfile.yml`; direct
`wails3 task ...` commands remain available. `make appimage` may download
AppImage packaging tools on first use. `make dmg` requires macOS; signing and
notarization remain separate steps (see [docs/m9-acceptance.md](docs/m9-acceptance.md)).

### Versioning

`VERSION` is the single authoritative application version. After editing it, run
`make sync-version` and review the generated changes. Do not manually edit
generated version fields or `frontend/src/generated/version.ts`. The script
currently accepts numeric three-part versions such as `0.1.0` and derives
format-specific values such as the four-part MSIX version.

`sync-version` is deliberately **not** a build dependency because it rewrites
tracked files. The read-only `check-version` target is a prerequisite of `make
dev`, `make build`, `make package`, `make appimage`, `make dmg`, and `make check`,
so stale metadata stops those commands without modifying the working tree.
After all checks pass, the release tag is `v$(cat VERSION)`.

Tests and Firefox acceptance use the synthetic `testdata/bookmarks-sample.json`;
no personal bookmarks file is required. `FBM_EXAMPLE_PATH` can select another
uncompressed backup for an optional Firefox acceptance run.

Playwright uses `/usr/bin/chromium-browser` when present (or
`PLAYWRIGHT_CHROMIUM_EXECUTABLE`), so no browser download is required.
Real-WebView and per-OS signing/packaging checks remain manual; see
[docs/m9-acceptance.md](docs/m9-acceptance.md).

## Documentation

- [Implementation plan](docs/implementation-plan.md) — the authoritative
  specification and design decisions.
- [Development milestones and implementation notes](docs/milestones.md) —
  historical per-milestone implementation details and verification notes.
- [Acceptance, packaging and release checklist](docs/m9-acceptance.md) —
  historical results, current synthetic-fixture Firefox acceptance, and the
  remaining signing/notarization and per-OS manual checks.
- [Drag-and-drop WebView evaluation](docs/dnd-spike.md) — real-WebView findings
  and the chosen pointer-event approach.
- [20k-node benchmark](docs/m3-benchmark.md) — virtualization measurements.
- [Preferences design notes](docs/preferences-plan.md) — preferences model,
  persistence, dialog, font scaling and save-format specification.
- [Context-menu feature plan and verification](docs/context-menu-feature-plan.md) —
  Milestone 12 Open/Add semantics, review resolutions, Firefox spike evidence,
  and verification; the later **New folder inside** scope is recorded in
  [milestones](docs/milestones.md) and the implementation plan (§7.3).
- [AGENTS.md](AGENTS.md) — project rules for AI agents and contributors.

## License

Released under the [MIT License](LICENSE). Copyright © 2026 Andrea Cisternino.
