# FBM — Dual-Pane JSON Tree Explorer/Editor

Implementation plan. Status: **approved; Milestone 9 implemented 2026-12-26 (Firefox restore acceptance, packaging smoke, signing/notarization docs and cross-OS checklist) and the Preferences addendum implemented 2026-12-26 (configurable UI font size, indented/linearized save format, Go preferences persistence); all milestones 1–9 plus Preferences implemented and awaiting final user acceptance (Milestone 3 includes the independent-review remediation pass); Delete milestone implemented 2026-12-27; non-folder context-menu actions implemented 2026-12-29 with HTTP(S)-only opening after the maintainer rejected `place:` following the failed real-Firefox compatibility spike; milestone 13 “New folder inside” creation implemented 2026-12-29 (including an empty-folder Firefox restore case)**. Schema section (§11) integrates the delegated research agent's report, reviewed and spot-verified against the example file. Revision notes: independent review by Mistral 5 Flash (fresh session, read-only) identified 4 blockers and 8 should-fix findings; all are addressed in this revision. **D10 was reopened and the raw pre-scan is now in scope** (duplicate keys and unsafe integer tokens fail closed before `JSON.parse`; see §11).

Confirmed: D0 (Firefox Places bookmarks-backup editor only), D1 (expandable tree panes, constrained full-tree MVP — §5), D2 (**revised 2026-12-27 and 2026-12-29**: delete approved as a follow-up milestone; separator creation through “Add separator below” and single-folder creation through “New folder inside” approved on 2026-12-29; all other creation remains out of scope), D3 (edit only on single selection), D4 (built-in roots locked + friendly labels), D5 (normalize `index` on save), D6 (**revised for Preferences**: save format default 2-space indented, user-selectable linearized single-line via Preferences; Firefox-compatible; backup before first overwrite), D7 (pane state session-only in MVP; persistence post-MVP outside the document), D8 (no `"(copy)"` suffix), D9 (repair mode), D10 (raw pre-scan implemented; duplicate keys and unsafe integer tokens fail closed), D11 (compressed backups unsupported, detected with message), D12 (drag moves; platform copy modifier), D13 (editable fields: `title`, `uri`, `tags` only), D14 (block emptying a built-in root with message). Preferences (File → Preferences…; default 14 px UI font presets 12/13/14/16/18; Theme selector System/Light/Dark with Slate & Indigo light/dark palettes; indented/linearized save format; persisted to OS user config) are specified in [`docs/preferences-plan.md`](preferences-plan.md) and the theme addendum in §10.1.

**Sorting confirmed** (§7.1, §16.1): a folder can be sorted by title (context-menu action); sorting applies to its direct children only and happens independently within each section delimited by separator nodes, which stay fixed. No open decisions or pending inputs remain.

## 1. Goal and scope

A cross-platform desktop utility (Windows, macOS, Linux; no mobile) that resembles a dual-pane file manager but operates on a single JSON document containing a tree of nodes, not on the real filesystem.

In scope:

- Load one JSON tree document; both panes are independent **expandable tree views** of the **same** tree.
- Select items, including **multi-selection** (confirmed as important).
- Edit node properties: **`title`, `uri`, `tags`** only (confirmed, D13; see §10–§11).
- Copy and move items **within a pane** and **between panes**, with drag-and-drop as a first-class interaction and full keyboard operability.
- Delete selected items or the cursor row with plain `Delete` (plus tree-focused `Backspace` on macOS), including full folder subtrees, atomic lock/D14 guards, confirmation for large deletes, and undo/redo (implemented D2 revision; details in [`docs/delete-feature-plan.md`](delete-feature-plan.md)).
- Sort a folder's direct children by title, independently within each section delimited by separators (confirmed; §7.1).
- Open supported HTTP(S) bookmark URIs in Firefox, insert a separator below a clicked non-folder row, and create an empty default folder inside a clicked folder through the shared context menu (approved 2026-12-29; Open scope revised to HTTP(S)-only after the `place:` spike; §7.2–§7.3).
- Classical minimal desktop shell with modern accents: in-window menu bar, toolbar, dual tree panes with right-side resizable inspector, status bar; Slate & Indigo light/dark palettes with System/Light/Dark theme selector (confirmed; §10.1).
- Undo/redo for all mutations.
- Save back to JSON, preserving fields the app does not understand and keeping the file importable by its source application.

Out of scope (v1):

- Real filesystem operations, archive/FTP/network support, mobile, collaboration, plugins.
- Compressed Firefox backups (`bookmarks.jsonlz4` / `mozLz40`): detect and show a clear unsupported-format message, no decompression (confirmed, D11).
- Create nodes other than the explicitly approved “Add separator below” and “New folder inside” commands (D2 revised 2026-12-29; no generic bookmark/folder creation, naming dialog, or toolbar/menu command).
- Search/filter (possible later addition).

Reference fixture: `testdata/bookmarks-sample.json` — a deterministic, entirely synthetic Firefox Places backup (300 nodes, depth 6, 20 folders, 268 bookmarks, 12 separators) generated by `frontend/scripts/generate-sample-fixture.mjs`. Its structure models a larger real backup without copying personal data. The delegated schema agent identified the format from Mozilla source code and proposed the profile in §11.

## 2. Technology stack

| Layer | Choice | Notes |
|---|---|---|
| Desktop shell | **Wails v3** (pin exact release, currently v3.2.0) | Stable since v3.0.0 (Oct 2026). Go backend + OS WebView. Requires Go 1.26+ and Node/npm for frontend tooling. |
| Frontend | **React + TypeScript + Vite** | Wails templates support it directly. |
| UI look | Hand-built React components + CSS variables/modules; local inline SVG icons | Classical minimal in-window shell (§10.1); no heavy component library, no external fonts/icon CDNs, no network fetches. |
| State | **Zustand + Immer** | Normalized tree store; immutable updates enable undo/redo. |
| Drag & drop | **dnd-kit** (`PointerSensor` + `KeyboardSensor`) or a thin custom pointer-event layer | Genuinely pointer-event based, **not native HTML5 DnD**. Pragmatic drag-and-drop was rejected after review confirmed it wraps browsers' native HTML5 DnD (see §8). Final library choice is validated by a real-WebView spike in Milestone 1. |
| Validation | **Raw-text pre-scan** (`prescan.ts`) + **Zod** (or hand-written validator) + semantic checks in TS | Pre-scan rejects duplicate keys and unsafe integer tokens before parse; then load-time validation on a raw occurrence tree (errors vs warnings), per-field edit validation, repair mode. |
| Backend (Go) | Thin `DocumentService` + `PreferencesService` + `FirefoxService` | Native open/save dialogs, raw JSON byte transport, atomic save/backup/fingerprints, raw UTF-8 preferences JSON, and HTTP(S)-only Firefox discovery/launch with direct no-shell arguments. Document business logic remains in TS. (Recent files, window geometry, single-instance are post-MVP, §12.) |
| Tests | **Vitest** (model/ops/validator), **React Testing Library** (components), **Playwright** (browser dev build, DnD/keyboard), `go test` (shell) | |
| Build | Wails Taskfile-based build, Makefile wrappers, and `VERSION`-driven metadata synchronization | Pin Wails version; do not follow nightlies. `make sync-version` updates generated metadata after a version bump; read-only `make check-version` guards `dev`, `build`, `package`, `appimage`, `dmg`, and `check`. |

Platform baseline: Windows 10/11 (WebView2, preinstalled); macOS (WKWebView, Xcode CLT for builds); Linux GTK4 + WebKitGTK 6.0, i.e. Ubuntu 24.04+/Debian 13+/Fedora 40+. The legacy GTK3 fallback is gone in v3.1+, so older Linux distros are not a target.

**Key architectural rule:** the interactive document model, selection, clipboard, undo stack, DnD logic, validation and editing live in the **frontend**. Go never decodes/re-encodes the document; it only transports raw bytes. This avoids Go `encoding/json` key reordering, `float64` precision loss and HTML escaping of `&`/`<`/`>` (present in the real data).

## 3. Architecture

```
┌──────────────────────────── Wails app ────────────────────────────┐
│  Go shell (internal/docsvc)        Frontend (React + TS)           │
│  ┌──────────────────────┐  events  ┌────────────────────────────┐  │
│  │ Open/Save dialogs    │─────────▶│ Command dispatcher          │  │
│  │ ReadFile / WriteFile │◀────────▶│  (keymap, menus, DnD, UI)   │  │
│  │ Atomic save + backup │ bindings │ Places schema adapter       │  │
│  │ File fingerprint     │          │ RawDoc + validator + repair │  │
│  │ External-change info │          │ Document store + undo stack │  │
│  └──────────────────────┘          │ Clipboard + selection       │  │
│                                    │ Dual-pane UI + DnD + editor │  │
│                                    └──────────────┬─────────────┘  │
│                                                   │                │
│                                    FileProvider seam               │
│                                    ├─ WailsFileProvider (real)     │
│                                    └─ FakeFileProvider (browser/QA)│
└────────────────────────────────────────────────────────────────────┘
```

- **Go service** (`internal/docsvc`): bound to TS by Wails. Native dialogs; read/write raw UTF-8 bytes; atomic save (temp in same dir → fsync → rename, fsync dir on Unix); **mandatory** unique timestamped backup before first overwrite per session; load-time file fingerprint (size + mtime + SHA-256) checked before overwrite; menu events (minimal File menu). `PreferencesService` reads/writes raw preferences JSON atomically at `${XDG_CONFIG_HOME:-~/.config}/FBM/preferences.json` (macOS `~/Library/Application Support/FBM/preferences.json`, Windows `%AppData%\FBM\preferences.json`). `FirefoxService` (`internal/firefox`) validates the shared HTTP(S)-only URI contract, performs per-OS discovery/preflight, and launches direct argument arrays without a shell; it never sees the document. Recent files, window geometry and single-instance handling are deferred post-MVP (§12).
- **Platform seam** (`frontend/src/platform`): `FileProvider` interface with real Wails implementation and fake in-memory implementation, including `openInFirefox(uri)` and fake launch recording/failure hooks. Playwright drives the full UI in a browser against the fake provider.
- **Schema adapter** (`frontend/src/schema/places/`): the only module that knows the JSON shape. Exposes `prescanJson(text)` (raw-text integrity scan run before `JSON.parse`), `parseRaw` (occurrence tree for repair), `validateRaw`, `projectToDocument`, `serializeDocument`, `getKind`, `getDisplayName`, `getChildren`, `getFieldDescriptors`, repair actions, canonical folder/separator factories (`createFolder`, `createSeparator`), and hooks `newGuid()`, `allocId()`, `regenerateIdentity(clone)`, `normalizeContainer(container)`, `touch(node, parents, now)` plus `rewriteCopiedReferences` and `findPlaceReferenceIds`. Everything else works on the normalized model (or the raw repair model in repair mode, §4/§11).
- **Command dispatcher**: every user action (shortcut, click, DnD, menu event, button) resolves to a named command; keymap and menus are bindings to commands.

## 4. Data model

Aligned with the Places profile, there are **two representations**:

1. **`RawDocument` (parse + repair layer).** `JSON.parse` output is wrapped into an occurrence tree: every JSON object occurrence gets its own synthetic `OccId` (`occ-N`) regardless of its `guid` value; parent/child links are by occurrence; original objects and child arrays are kept as-is. This can represent duplicate guids, missing guids, a bad/absent root, malformed `children`, and non-object entries without losing occurrences. Validation runs on `RawDocument`.
2. **`DocumentState` (normalized editing layer).** Only built when validation has zero error-severity issues. **`NodeId` is the node's `guid`** (unique by validation, immutable). After a repair resolves all errors, the repaired raw document is projected into `DocumentState`.

In repair mode the UI renders/navigates the `RawDocument` (pane state keyed by `OccId`); editing is limited to targeted repair actions and fixes of invalid fields (§11). Raw mode is not projected into an overwriting guid-keyed map.

```ts
type NodeId = string;               // guid in a valid document; OccId in repair mode
type Kind = 'bookmark' | 'folder' | 'separator' | 'opaque';

interface DocNode {
  id: NodeId;
  kind: Kind;
  parentId: NodeId | null;          // null only for the document root
  children: NodeId[];               // authoritative order; [] for leaves/empty folders
  raw: Record<string, unknown>;     // all original fields except children; unknown fields kept verbatim
}

interface DocumentState {
  rootId: NodeId;                   // guid "root________"
  nodes: Record<NodeId, DocNode>;
  nextId: number;                   // monotonic high-water mark (max(id)+1); NOT restored by undo; gaps never reused
  dirty: boolean;                   // current history revision !== saved revision marker
  filePath: string | null;
  fingerprint: FileFingerprint;     // size, mtime, SHA-256 at load/last save
  validation: ValidationReport;     // errors, warnings, opaque nodes, repair offers
  repairMode: boolean;
}
```

- Normalized `nodes` map + `children` arrays; **array order is authoritative in the editing model**. On load, each container's child `index` values must be strictly increasing in array order (gaps allowed, e.g. root `0,1,3,4`); disagreements are load errors fixed only by an explicit repair that reorders by `index` (or re-indexes by array order) — never silently reinterpreted. After load, `index` is derived and written as array position.
- `raw` keeps every non-`children` field, including unknown ones and original property order; only edited fields are updated. `children` is reattached in canonical position on serialize.
- `id` (numeric legacy key) lives in `raw`; adapter tracks `nextId` as a high-water mark outside undo state and assigns fresh IDs to new/copied nodes, never filling gaps (observed max 8,149; 2,959 unused IDs). Redo reuses the identities recorded in the redo entry; if new nodes were created after an undo, their IDs come from the still-advanced high-water mark so redo cannot collide.
- `guid` uniqueness is enforced document-wide. Copy generates a new 12-char `[A-Za-z0-9_-]` guid from `crypto.getRandomValues`, collision-checked and retried. Copy references among copied nodes are rewritten via an old→new guid map (§7, §11).
- Special keys (`__proto__`, `constructor`, …) are treated as plain data: own-property access, object spread, no assignment onto `{}`-prototype objects.
- Rendering/history design is validated early: no virtualization by default (memoized rows only), but Milestone 3 contains a fully-expanded 20k-node two-pane benchmark (render/update time and undo memory) before committing; enable virtualization/compact history if needed.
- Pane view state references nodes by `NodeId`: expanded/selected nodes **follow their folder across moves**; IDs that no longer exist are dropped when reconciling view state. In repair mode state uses `OccId` and is remapped when the repaired document is projected.

### Per-pane view state

```ts
interface PaneState {
  expanded: Set<NodeId>;            // containers whose children are currently shown
  selection: NodeId[];              // ordered as displayed; Set semantics
  cursorId: NodeId | null;          // keyboard focus row
  anchorId: NodeId | null;          // range-selection anchor
  scrollTop: number;
}

interface ViewState {
  activePane: 'left' | 'right';
  panes: { left: PaneState; right: PaneState };
}
```

Both panes reference the same `DocumentState`. The document root is always each pane's tree root; it is not rendered as a row, and its four built-in children are the top-level rows. There is no per-pane location or breadcrumb in the MVP. View state is never serialized into the JSON file.

## 5. Pane UX (D1 confirmed: expandable tree panes, constrained MVP)

Both panes are **expandable tree views of the full document**, rooted at the document root, with independent view state.

- **Visible rows** are a pre-order flattening of the tree expanded according to the pane's `expanded` set. Top-level rows are the four built-in folders (plus any preserved extra root-level node such as a legacy `tagsFolder`, shown read-only and never editable/movable); children appear indented when expanded.
- **Expanding/collapsing**: a chevron or double-click toggles a container; Enter/Right/Left provide keyboard control (§9). Empty folders have no children and no chevron. Expansion state is per pane, session-only, and starts with built-in roots collapsed (four rows per pane).
- **Row contents**: indentation by depth, expand/collapse chevron for non-empty folders, display name, type badge/icon from the adapter. **Built-in roots display friendly labels** derived from the `root` marker ("Bookmarks Menu", "Bookmarks Toolbar", "Other Bookmarks", "Mobile Bookmarks"); their stored `title` stays untouched.
- **No location/navigation bar**: every node is reached by expanding its ancestors. No breadcrumb, no "open container replaces listing", no Backspace-up (Left moves to parent, §9). A per-pane subtree-root selector is out of MVP scope.
- **Locked built-in roots**: the document root has no row and is never a drop/paste target; the four built-ins cannot be moved, reordered, copied, deleted, or supplemented as root-level nodes. Their contents are fully editable, including inserting children through the approved context-menu commands. D14 blocks any user operation that would empty a built-in root; a pre-existing empty built-in root simply loads with a warning (Firefox skips empty roots on import) and is not a save-blocking error (§11).
- **Why this shape**: quick cross-pane DnD needs visible targets in both panes; both panes can expand different branches. Keeping both panes rooted at the document root removes the whole location/breadcrumb/"pane follows deleted folder" layer, so the incremental cost over listing panes is limited to the view layer (visible-row flattening, expand/collapse, selection pruning, tree drop targets).

Migration note: the model, operations, adapter, undo and clipboard are view-agnostic and unchanged whether panes are trees or lists. Adding a different pane presentation later would only touch the view layer (§14 `ui/`, `keys/`, `dnd/`).

## 6. Multi-selection model

Selection is **per pane**: each pane has its own selection, cursor and anchor; operations act on the **active pane's** selection (or on the drag payload for DnD). A drop on the other pane makes that pane active afterward.

Mouse:

- Click: select only that row; set cursor + anchor.
- Ctrl/Cmd+click: toggle that row in the selection; set cursor; keep anchor.
- Shift+click: replace selection with the contiguous range of **visible rows** from anchor to clicked row; cursor = clicked row.
- Drag starts **only** when the pointer goes down on a draggable (non-built-in) row. If the pressed row is selected, the payload is the pruned selection minus built-ins; if it is unselected, it becomes the only selection and the payload. Pressing on a built-in row never starts a drag, even when other rows are selected (no surprise dragging of selected descendants).
- Clicking the chevron toggles expansion without directly selecting the row or moving the cursor; normal collapse reconciliation (below) still applies.

Keyboard (tree focused):

| Key | Action |
|---|---|
| ↑ / ↓, Home / End, PgUp / PgDn | Move cursor over visible rows; selection becomes just cursor |
| Shift + those keys | Extend selection over visible rows from anchor to new cursor |
| → | Collapsed container: expand. Already expanded container: move cursor to first child. Leaf: no-op |
| ← | Expanded container: collapse. Otherwise move cursor to parent row (if visible); no-op at top level |
| Ctrl/Cmd + ↑/↓ | Move cursor without changing selection |
| Space | Toggle cursor row in selection |
| Ctrl/Cmd + A | Select all visible rows in the active pane (selectable ones) |
| Esc | Clear selection (cursor stays) |
| Alt + ↑/↓ | Reorder the topmost selected rows within their common parent when they all share one parent; otherwise no-op with a hint |

Rules and edge cases:

- Selection order is visible pre-order (flattened tree) regardless of click order. Range selection covers visible rows only; hidden descendants of collapsed containers are never selected directly.
- **Cursor vs selection (command targets).** Cursor and selection are separate; `cursorId` may differ from the selected rows (e.g. Ctrl/Cmd+↑/↓ or → moves the cursor without changing selection). Command targets are fixed:
  - **Selection-based** (use the active pane's selection): drag/cut/copy/move payloads, Alt+↑/↓ reorder, inspector contents, editing, F2, "N items selected".
  - **Cursor-based** (use the focused row): ↑/↓ range navigation, ←/→ collapse/expand/parent/first-child, Enter toggle, context-menu target, **paste target** (cursor row if container, else its parent container), Shift+F10.
  - Inspector: exactly one selected node → its properties (even if the cursor sits elsewhere); multiple selected rows → "N items selected"; empty selection → nothing. F2/edit enabled only when exactly one node is selected and focuses that node's title field, not the cursor row.
- **Redundant selection pruning**: when a selected container and any of its descendants are both selected, operation payloads (drag, cut, copy, move, delete) and payload counts use only the **topmost** selected nodes (`pruneSelection` in `model/selection`). The visual selection may still show both rows. The inspector's "N items selected" reflects the actual number of selected rows, so editing (allowed only when exactly one row is selected, D3) stays disabled for a range that includes a folder and its child.
- **Built-in roots** can be selected and expanded/collapsed, but are excluded from move/copy/cut/drag/delete payloads; if a selection contains built-ins plus normal nodes, the payload is the normal nodes only; built-in-only selections disable those operations. Delete falls back to the cursor only when the raw selection is empty (§9).
- **Collapse reconciliation** (applies to chevron click, Enter, Left, and any programmatic collapse): descendants that become hidden are removed from that pane's selection; if the cursor was hidden it moves to the collapsed container; if the anchor was hidden it becomes the collapsed container; selection order is recomputed. Expanding never changes selection or cursor. Other panes are untouched.
- After an operation, the destination parent is **auto-expanded** in the destination pane, which becomes active; inserted/moved nodes are selected there (cursor on the first inserted/moved node). Source pane view state is reconciled (missing IDs dropped, hidden selections pruned, cursor clamped).
- Cut nodes are visually dimmed in both panes while the clipboard is in cut mode.
- Selecting a container row moves/copies the whole subtree implicitly.
- In multi-selection, the inspector shows "N items selected"; editing applies to a single selection only (confirmed, D3).

## 7. Operations, semantics, undo

All mutations are pure functions in `model/operations` wrapped as commands. Each user action = one undoable command. Operations receive an injected environment (`now()`, `newGuid()`, `allocId()`) so tests are deterministic; production injects `Date.now()*1000`, crypto guid generation and the id allocator. Undo history stores document patches (or immutable snapshots), a saved-revision marker, and before/after **selection + cursor** for the pane(s) the command modifies. Expanded sets are not rewound wholesale: after undo/redo, missing IDs are dropped and parents needed to reveal restored selection or cursor are expanded; unaffected pane state is preserved. Delete additionally records only the deleted-subtree containers that were expanded before the operation so undo can restore those specific expansion IDs without rewinding unrelated view state. `nextId` is a high-water mark outside history. History depth ~100; new action after undo truncates redo. Undo restores identities and timestamps exactly (including deleted/copied nodes).

| Operation | Behaviour |
|---|---|
| **Move (reorder / reparent)** | Remove selected IDs from source `children`, insert at computed index preserving relative order. Preserve `guid`, `id`, `dateAdded`, content, unknown fields, subtree identities. Set `lastModified = now` on moved nodes, source parent, destination parent (clamped ≥ each node's `dateAdded`). Recomputed `index` in source and destination parents. Reject moving a folder into itself or a descendant; reject built-in roots; reject adding a child to the document root; reject emptying a built-in root (D14 mutation guard; Firefox skips empty roots on import) with a clear message. |
| **Copy** | Deep-clone each selected subtree. Adapter assigns **new `guid` and `id` to every node in the copy** (monotonic IDs from the high-water mark, collision-checked guids, no `" (copy)"` title suffix — confirmed, D8), builds an old→new guid map for the copied subtree, rewrites `place:` query values that reference a copied guid (specifically `parent=<guid>` parameters, e.g. "Recently Bookmarked in this folder") via the adapter's `rewriteCopiedReferences`; references to uncopied guids and unknown fields are left untouched (documented residual limitation), sets `dateAdded = lastModified = now`, drops `root` (built-ins cannot be copied), bumps destination parent `lastModified`, keeps all other content/unknown fields. Insert at target. |
| **Cut / Paste** | Internal clipboard `{mode: 'cut' \| 'copy' \| null, payload}`. **Cut** stores live node IDs, dims nodes, and is invalidated/cleared if any payload node disappears or changes parent before paste (before-paste validation also catches stale IDs); paste performs a Move and clears the clipboard. **Copy** takes an immutable snapshot at copy time and stays valid across arbitrary edits/undo until replaced, document close, or repair transition. Each copy paste assigns fresh guids/ids/timestamps and rewrites copied references as above. Paste target uses the **cursor** (§6): focused row if it is a container, otherwise the focused row's parent container; append at end for MVP. Disabled if there is no cursor or the target would be the document root; same cycle, built-in, and D14 rules apply. Clipboard and history are cleared when opening/creating another document. |
| **Edit** | Commit changed `title`/`uri`/`tags` of the **single selected node** (§6/D3) as one command after validation; if no value changed, no command, no timestamps, no history entry. Set node + direct parent `lastModified = now` (clamped). Clearing all tags removes the `tags` key; tags stored canonical (ascending Unicode code-point order, exact dedupe). Invalid edits never mutate state, timestamps, or history. |
| **Delete** | Implemented D2 follow-up (2026-12-27). Plain `Delete` targets the active pane's operable selection payload, or the cursor only when the raw selection is empty. Locked roots/extra-root subtrees are rejected; mixed UI selections filter locked nodes before strict planning. Folder deletion removes the complete subtree, updates surviving parents, preserves surviving raw fields and `nextId`, and is one undoable command. D14 atomically blocks emptying a built-in root. Deletes removing at least 10 distinct nodes require confirmation; smaller deletes are immediate. Surviving `place:` references are detected through the schema adapter, left unchanged, and surfaced as non-blocking warnings. Both panes reconcile from their own pre-delete visible rows; undo restores exact nodes/focus and only narrowly required deleted-subtree expansion. Full semantics: `docs/delete-feature-plan.md`. |
| **Open in Firefox** | Approved context-menu follow-up (2026-12-29). Targets the clicked bookmark’s last committed supported URI, with target+URI-specific pending-draft gating. Launches Firefox through a native no-shell service; does not mutate document contents, history, dirty state, selection, or cursor. Only HTTP(S) is supported; `place:` is explicitly disabled after the failed real-Firefox spike and maintainer scope decision in §7.2. |
| **Add separator below** | Approved separator D2 exception (2026-12-29). Inserts exactly one canonical separator at `targetIndex + 1` for an unlocked non-folder target with an editable folder parent. Always inserts, including end/consecutive cases. Fresh GUID/high-water ID and timestamps, parent `lastModified`, one undoable command, and atomic validation/allocation failure. Full semantics: §7.2 and `docs/context-menu-feature-plan.md`. |
| **New folder inside** | Approved single-folder D2 exception (2026-12-29). Appends exactly one canonical empty folder titled `New folder` as the clicked folder's last child, including inside built-in roots. No dialog/focus/numbering; duplicates allowed. Fresh GUID/high-water ID and timestamps, clamped parent `lastModified`, one **Add folder** undoable command, atomic guards/allocation failure, and dual-pane view restoration. Full semantics: §7.3. |
| **Create (general)** | Not in scope except for the explicit separator and single-folder commands above (confirmed, D2 revised 2026-12-29). New-node defaults for other kinds remain specified by the schema report for later. |

Normalization rules enforced before save (adapter hooks or serializer):

- `index = position` for every container's children (root's loaded gap 0,1,3,4 normalizes to 0,1,2,3 — confirmed, D5).
- `children` omitted on empty folders; `children: []` accepted on load but never written.
- `lastModified >= dateAdded` invariant always maintained; `now() = Date.now() * 1000` (µs, safe integer; valid until year ~2255).
- Built-in root markers/guids fixed; document root has `root: "placesRoot"`.
- No-op moves produce no undo entry and no timestamp changes.
- **Save pipeline order:** build the normalized candidate (recompute every container's `index = position`, omit empty `children`, apply pending edits) → validate that candidate (errors block save) → serialize in the chosen format (default 2-space indented; optional linearized) → output pre-scan → Go atomic write. Validation never runs on the pre-normalization stale-index state.

### 7.1 Folder sorting (confirmed)

**Command and UI**: "Sort by title" in a folder row's context menu. It applies to the **clicked folder's direct children only** — never recursively to descendants. Available for any folder, including the built-in roots (their contents are editable); not available for leaves, opaque nodes, or the document root (which has no row).

**Section algorithm** — pure function `sortFolderChildren(children, nodes, compare)` in `model/sort.ts`:

- **Separators split sections.** Separator nodes (`kind === 'separator'`, identified from node type, never from the empty title) divide the folder's child array into maximal runs of non-separator children ("sections"). Leading, trailing, and consecutive separators produce empty sections. Separators are never moved or reordered and stay at their existing indices (each section keeps its length, so separator positions are naturally unchanged).
- **Each section is sorted independently.** No node ever crosses a separator. Within a section, **folders come first**, followed by non-folder nodes (bookmark, opaque, etc.); each group is sorted by `title`, ascending (Firefox-like behavior). A missing/non-string title sorts as `""`.
- **Stable sort.** Equal titles within the same group keep their original relative order. Titles are compared as stored (raw, never trimmed or case-normalized); separators stay fixed boundaries.
- **Collation**: `Intl.Collator(locale, { numeric: true, sensitivity: 'base' })` — locale-aware, case/accent-insensitive alphabetic order with natural number ordering ("File 2" before "File 10"). Locale defaults to the UI/system locale; the comparator is injectable so unit tests use a fixed locale. (Chosen default; easy to switch to accent/case-sensitive or code-point order if preferred.)
- **No-op cases**: empty folder, only separators, every section of length ≤ 1, or the result equals the current order → no undo entry, no dirty change, no timestamp change.

**Effects when order changes**:

- Updates the folder's `children` order in memory; `index` values are recomputed on save (D5).
- `lastModified = now` on the parent folder and on every child whose position actually changed (clamped ≥ `dateAdded`); separators and children that kept their index are untouched.
- One undoable command; undo/redo restores the exact previous order and timestamps.
- Selection and cursor in **both panes** stay attached to the same guids and simply re-render at their new positions; expanded sets are unchanged.
- DnD/copy/move behavior is unaffected: separators remain ordinary selectable/movable/copied nodes, and drops may cross separators; the separator restriction applies only when the Sort command runs.

**Context menu**: small in-app context-menu component (custom DOM, anchored at pointer or keyboard focus) opened by right-click, `Shift+F10`, or the `Menu` key. Folder rows contain **New folder inside** first (§7.3), then "Sort by title" (shown/enabled for folders that have at least one section with ≥ 2 members); non-folder rows contain the commands in §7.2. Actions target the clicked/cursor row regardless of the current selection; right-click highlights the target row without changing selection. The default webview context menu is suppressed on tree rows, but not inside text inputs. The shared multi-item keyboard/focus and originating-pane policy is specified in §7.2.

### 7.2 Non-folder context-menu actions (approved 2026-12-29)

Full requirements and verification gates are in [`docs/context-menu-feature-plan.md`](context-menu-feature-plan.md).

**Coverage and targeting**: bookmarks, separators, and opaque rows show both "Open in Firefox" and "Add separator below", with independent disabled states and accessible reasons. Open is meaningful only for supported bookmarks. Add requires an unlocked non-folder target and an editable folder parent, using `validateDestination`-style parent checks rather than `isLockedForMutation(parentId)` so built-in-root contents remain editable. Multi-selection never batches these commands. Repair mode, stale/missing targets, and targets no longer visible in the originating pane are rejected.

**Uniform pane/focus policy**: merely opening the menu preserves selection, cursor, and active pane. Cancel/Esc/Tab/outside close and Open activate `contextMenu.paneId` and focus its tree without changing selection/cursor. Add makes the originating pane the destination, selects/cursors the new separator, and focuses its tree. Sort follows the same originating-pane activation/focus rule while preserving GUID-based selection/cursor. This intentionally replaces the previous implementation’s inconsistent focus/active-pane behavior when opening a menu in an inactive pane. `viewBefore`/`viewAfter` include `activePane`; undo restores the previous supported view and redo the post-command view. Existing `ViewFocus` does not restore anchor or `scrollTop`: anchor derives from restored cursor, only required ancestors expand, and the pane scrolls the restored cursor into view.

**Menu lifecycle/accessibility**: generalized descriptors support multiple items, first-enabled focus, Arrow Up/Down/Home/End navigation that skips disabled items, Enter/Space, Esc/Tab, outside close, and viewport clamping. Disabled reasons use `aria-describedby` plus a hover/focus-visible wrapper or equivalent, not solely a disabled button’s `title`. Menus close on document replacement (open/load/reload/repair transition/completion), document/history mutation, relevant view changes, scrolling/collapse/virtualization/target loss, and resize; invocation revalidates anyway. Pending editor draft/error changes recompute disabled states in place rather than closing the menu, including an invalid blur that publishes its error just after opening.

**Open in Firefox**: uses the clicked bookmark’s last committed `raw.uri`, never uncommitted inspector text. Pending draft/error gating applies only when the single-slot state matches both target `nodeId` and `field === "uri"`; other fields or a different selected node do not block. Tree-focus blur commits a valid selected-node URI draft before menu opening, while an invalid matching URI remains disabled. Open does not save or mutate document contents/history/dirty state/selection/cursor/clipboard. A dedicated generation counter invalidated on every document replacement and newer action prevents stale async status.

The frontend schema classifier and Go defense-in-depth validator share one contract and test vectors: case-insensitive `http`/`https` only; literal HTTP(S) `//` with a nonempty, well-formed host authority ending at the first `/`, `?`, or `#`; and rejection of NUL, C0/C1 controls, Unicode White_Space, and U+FEFF. `place:` is explicitly rejected with a smart-query explanation; `javascript:`, `data:`, `file:`, and custom schemes are also disabled. Accepted original URI bytes are preserved without JavaScript `URL` or `net/url` normalization.

Wails’ default-browser opener is not used. A registered `internal/firefox` service launches Firefox with direct `os/exec` argument arrays, never a shell, after discovery/preflight and asynchronously reaps the child. `FIREFOX_BIN` is an executable override only: an absolute/path-containing value is used exactly; a bare name resolves through `PATH`; invalid overrides never fall back. Linux uses `firefox`/`firefox-esr` and standard locations. macOS discovers the bundle through Launch Services/metadata and standard Applications locations, verifies `Contents/MacOS/firefox`, and launches it directly (any retained `open` helper must be awaited with timeout/status checking). Windows checks HKCU/HKLM `PathToExe` in applicable 32/64-bit registry views and standard install locations. Status says "Firefox launch requested", not "Page opened".

The real-Firefox 162.0.2 spike passed local HTTP(S) startup opening but produced "Problem loading page" for both matching and missing `place:` queries in an explicitly selected disposable profile; existing-instance headless handoff was inconclusive. The maintainer therefore revised Open to **HTTP(S) only** on 2026-12-29. `place:` bookmarks remain editable/preserved but are never launched; any future support requires a new proposal and successful evidence. Production HTTP(S) launching uses the normal/default profile and existing-instance handoff, with real-WebView/per-OS checks still required. Nonstandard installations may require `FIREFOX_BIN`.

**Add separator below**: strict pure planning verifies the visible target, direct parent/index, parent editability, and defensive depth guard before allocation. Every activation inserts exactly one separator at `targetIndex + 1`, including last-child, existing-separator, and consecutive cases. Thrown GUID and ID allocation failures are atomic. The canonical raw key order is `guid`, `title`, `index`, `dateAdded`, `lastModified`, `id`, `typeCode`, `type`, with a fresh collision-checked GUID, high-water numeric ID, `title: ""`, microsecond `dateAdded = lastModified = now`, `typeCode: 3`, and `type: "text/x-moz-place-separator"`; no `root`, `children`, `uri`, `tags`, `iconUri`, or inherited unknown fields. Only the new node, parent children/`lastModified`, and `nextId` change; existing siblings keep raw fields/timestamps and indexes normalize on save.

Add is one history entry labelled "Add separator". Redo restores the same GUID/ID/timestamps/position and `nextId` never decreases. Clipboard entries remain valid. The new separator becomes a sorting boundary; consecutive separators form empty sections. Status is `Added separator below "<label>" — Ctrl+Z to undo` on Windows/Linux and `Added separator below "<label>" — Cmd+Z to undo` on macOS, using `Separator` for separator targets and `getDisplayName(target) || "(untitled)"` otherwise. A real eighth Firefox restore case targets `bbbbbbbbbbbb` in `createRichPlacesDoc()`, producing `aaaaaaaaaaaa`, `ssssssssssss`, `bbbbbbbbbbbb`, new separator, `ffffffffffff`, `dddddddddddd`, and verifies GUID/type/position/surrounding order without relying on consecutive/trailing-separator normalization. A Firefox `SKIP` is never reported as a pass.

### 7.3 New folder inside (approved 2026-12-29)

**Scope and UX**: folder rows expose **New folder inside** alongside the existing **Sort by title**, with creation first. It appends exactly one new folder as the clicked folder's **last** child, with default title exactly `New folder`. No confirmation, naming dialog, automatic title focus, automatic numbering/unique-name rewriting, toolbar/menu-bar command, or global shortcut is added. Duplicate titles are valid. Multi-selection never batches creation; the command acts only on the clicked/cursor folder. The new folder is selected (cursor and anchor), the originating pane becomes active and its destination folder auto-expands, the new folder's tree receives focus (retained, not moved to the title input), and the inspector opens on the new folder. Later inspector/F2 renaming remains a separate undoable edit.

**Guards and targeting**: creation inside built-in roots is allowed because their contents are editable; use `validateDestination`-style checks rather than `isLockedForMutation` on the destination. Reject the document root (no row), extra/legacy root subtrees, missing/stale/invisible targets, non-folder rows, repair mode, and maximum-depth violations. Disabled menu items expose accessible reasons. Opening the menu still preserves selection/cursor/active pane; cancellation and other command focus/active behavior follow §7.2. Pending editor state is revalidated/cleaned so no stale draft/error/focus request attaches to the new folder. The other pane is reconciled while preserving its GUID-based selection/cursor/expansion.

**Canonical node and atomicity**: schema-owned `createFolder(...)` reuses `allocateFreshIdentity` and the operation environment. The raw key order is `guid`, `title`, `index`, `dateAdded`, `lastModified`, `id`, `typeCode` (`2`), `type` (`"text/x-moz-place-container"`). It contains no `root`, `children`, `uri`, `tags`, `iconUri`, or inherited unknown fields; empty folders omit `children` on save. Validation completes before allocation. A fresh collision-checked GUID and monotonic high-water numeric ID are assigned; `dateAdded = lastModified = now` (µs); the initial `index` is the appended position; only the new node, the parent children/`lastModified` (clamped ≥ `dateAdded`), and `nextId` change. Existing siblings keep raw fields/timestamps; indexes normalize on save. Thrown timestamp/GUID/ID failures and exhaustion are atomic with no document, view, history, dirty, or `nextId` mutation.

**History/view**: one history entry labelled exactly `Add folder`. Undo/redo restores exact GUID/numeric ID/timestamps/position and supported view/active-pane/dirty state; `nextId` never decreases. Existing clipboard entries remain valid. Status is clear and platform-appropriate: `Added folder inside "<label>" — Ctrl+Z to undo` on Windows/Linux and `Added folder inside "<label>" — Cmd+Z to undo` on macOS, using `getDisplayName(target) || "(untitled)"`.

## 8. Drag and drop

Built on a **pointer-event** implementation (dnd-kit with `PointerSensor`, or a thin custom pointer layer if the Milestone 1 spike shows dnd-kit's tree/overlay ergonomics don't fit). **Not native HTML5 DnD.** Note: Pragmatic drag-and-drop was considered earlier, but review confirmed it wraps the browser's built-in HTML5 DnD; the plan no longer relies on it. A real-WebView spike (WebKitGTK, WebView2, WKWebView) in Milestone 1 validates drag previews, modifiers, hover-expand, auto-scroll and cross-pane drops before the DnD milestone.

- **Drop resolution is a pure function**: `resolveDrop(mode, payloadIds, target, doc) → { parentId, index, orderedChildren } | { error }` in `model/dnd.ts`; the view only picks the target and calls it. Both the indicator validity and the applied mutation come from the same result, so they cannot disagree.
- **Drag source**: the pruned payload of selected rows (topmost selected nodes; multi-drag shows a count badge, e.g. "3 items"). Dragging a folder drags its full subtree implicitly. Built-in roots are never part of a payload. A drag can start only when pointer-down is on a non-built-in row; pointer-down on a built-in row never starts a drag, even if non-built-in descendants are selected.
- **Drop targets (visible tree rows only)**:
  - Row top/bottom edge → insert before/after that row as a sibling in that row's parent (reorder within the same parent, or reparent into the target row's parent at that index). Insertion index is computed on the final array with dragged rows/subtrees removed; non-contiguous selections keep their original relative order.
  - Container row middle zone → move/copy **into** that container = **append at end** of its `children`. Any folder, including built-in roots, is a valid "into" target for non-built-in nodes. A **collapsed** container is a valid "into" target directly.
  - **Hover-to-expand**: hovering over a collapsed container's "into" zone for ~500 ms expands it (view-only) so deeper targets become reachable mid-drag. Collapsed descendants are never drop targets until revealed.
  - No empty-area or document-root drop target in the MVP (the root has no row; no new root children).
- **Validity (mode-aware, re-evaluated when the modifier changes)**:
  - Both modes reject: the dragged node itself or any node inside a dragged subtree as target; before/after a built-in root row; document root/empty-area.
  - **Move/cut** additionally rejects: moving/cutting the last child out of a built-in root (D14); copying/moving built-in roots themselves.
  - **Copy** out of a built-in root (even its last child) is allowed because the source is unchanged. Copying a folder into its own subtree is disallowed in the MVP for parity with move (explicitly documented; no nested self-clone).
  - Rejected drops change nothing and show no indicator; a D14 rejection also shows the reason message.
- **No-op resolution**: if `resolveDrop` yields the same parent and final order as today (e.g. dropping back in place), the drop is a no-op — no command, no timestamps, no undo entry.
- **Visual feedback**: insertion line before/after, highlight on container "into" targets, counter badge, invalid cursor where the platform allows it; auto-scroll near pane edges.
- **Cross-pane**: `resolveDrop` runs against the target pane's visible tree; destination pane becomes active, destination parent auto-expands if needed, and the moved/inserted nodes are selected there (cursor on the first). Source pane view state is reconciled (hidden-selection pruning, cursor clamp).
- **Modifier (confirmed, D12)**: drag moves by default; holding the platform-standard copy modifier copies — **Ctrl** on Windows/Linux, **Option (⌥)** on macOS (Finder convention, `altKey` in the key event). Releasing/pressing the modifier mid-drag re-runs resolution for the effective mode and updates the indicator. Cut/copy/paste always offers both explicitly.
- **Separators**: ordinary selectable/movable/copyable nodes in DnD; drops may cross them. Separator boundaries only matter when the Sort command runs (§7.1).
- **Keyboard parity**: Alt+↑/↓ reorders; Ctrl/Cmd+X/C/V covers reparent/copy.

## 9. Keyboard and command map

Shortcuts are handled in the frontend by a focus-aware keymap (single source of truth). Platform modifier: Cmd on macOS, Ctrl elsewhere. While focus is inside a text input, global shortcuts are disabled except Enter (commit) and Esc (cancel).

| Shortcut | Command |
|---|---|
| F2 | Edit focused node's properties (focus inspector title field) |
| Delete (plus Backspace in a tree on macOS) | Delete the operable selection payload, or the cursor row only when selection is empty; large deletes require confirmation |
| Enter | On container row: toggle expand/collapse. On leaf: no-op. In text field: commit |
| ← / → | Collapse / move to parent; expand / move to first child (see §6) |
| Shift+F10 / Menu key | Open context menu on focused row ("New folder inside"/"Sort by title" for folders; Open/Add commands for non-folders) |
| Tab / Shift+Tab | Switch active pane |
| Ctrl/Cmd+C, X, V | Copy, cut, paste |
| Ctrl/Cmd+Z | Undo |
| Ctrl/Cmd+Shift+Z, Ctrl+Y (Win/Linux) | Redo |
| Ctrl/Cmd+A | Select all visible rows in active pane (selectable ones) |
| Ctrl/Cmd+O | Open file |
| Ctrl/Cmd+S | Save (disabled/no-op if not dirty or document invalid) |
| Ctrl/Cmd+Shift+S | Save As |
| Ctrl/Cmd+, | Preferences… |
| Esc | Clear selection / cancel edit / close dialog |

Command targets follow §6: selection-based commands (copy/cut/reorder/F2/edit) use the active pane's selection; cursor-based commands (paste, Enter, Left/Right, context menu) use the focused row. Delete is selection-based whenever the raw selection is non-empty and falls back to the cursor only when that selection is empty.

Menu bar (confirmed in-window, §10.1): a custom slim menu bar — File (Open…, Save, Save As…, separator, Preferences…, separator, Quit) and Help (About). Menu items show their shortcut hints but do **not** register native accelerators; clicking a menu item dispatches the same named command as the keymap. No native application menu is used, so there is no double-firing or macOS text-field accelerator conflict.

## 10. User interface: shell, editing and inspector

### 10.1 Application shell and visual design (confirmed)

Classical, minimal desktop utility; **top to bottom**: in-window menu bar → toolbar → workspace (left pane | splitter | right pane | inspector sidebar) → status bar. System-aware light/dark theme.

**Window**: keep the native OS title bar (no frameless/custom chrome). Title `FBM — <filename>` plus a dirty marker (`●`); default size ~1200×760, minimum ~900×560. Splitter/inspector sizes are session-only; window-geometry persistence is post-MVP (D7, §12).

**Menu bar (in-window, custom)**: slim flat bar (~28px) at the top of the window on all platforms, rendered as an accessible ARIA menubar (roving focus, arrow keys, Enter, Esc, outside-click close). Menus:
- **File**: Open…, Save, Save As…, separator, Preferences…, separator, Quit.
- **Help**: About.

Items display shortcut hints (Cmd symbols on macOS, Ctrl elsewhere); disabled states sync with command availability (Save disabled when clean, invalid, or pending editor input is invalid; Save As disabled when invalid/repair mode; Open/About/Preferences always enabled). Menu clicks go through the same command dispatcher as keyboard shortcuts. No Edit menu in MVP (undo/redo/cut/copy/paste are keyboard-first and listed in tooltips/help; can be added later without layout change).

**Toolbar**: ~38px bar directly below the menu bar. Left-aligned buttons **Open**, **Save**, **Save As**; **About** right-aligned. Each button has a small local inline-SVG icon plus a short text label, tooltip with name + shortcut, hover/pressed states, and identical enabled/disabled state to the corresponding menu item. No other toolbar buttons (per confirmed minimal scope; undo/redo are keyboard shortcuts, not toolbar buttons).

**Workspace** (fills height between toolbar and status bar; horizontal flex):
- **Left pane** (flex 1, min-width ~280px) | **vertical splitter** (6px hit area, 1px visible line; drag to resize, double-click resets 50/50) | **Right pane** (flex 1, min-width ~280px) | **inspector resize handle** (6px vertical separator; drag or ArrowLeft/ArrowRight in 16px steps, Shift = 32px, double-click/Home resets to 300px; visible only while the inspector is expanded) | **inspector sidebar** (default 300px, min 260px, hard max 520px, additionally capped to the workspace width so both tree panes always keep at least 280px each; collapsible via its header control).
- The active pane is marked subtly (2px accent edge or focus ring); inactive pane's selection is muted. Each pane scrolls independently. No pane headers, breadcrumbs, tabs, or side navigation.
- **Tree rows**: ~24px high, 16px indentation per depth; chevron for non-empty folders; small local SVG kind icon/badge (folder, bookmark, separator, opaque — never fetched favicons); display name ellipsized with full-title tooltip; built-in roots show friendly labels; separator rows render as muted divider rows with a small "Separator" badge so they remain selectable; opaque rows are muted with an "unknown" badge. Selected rows use the accent tint; cursor row has its own focus ring; cut rows are dimmed; drop indicators are a 1–2px accent line or an "into" row highlight; invalid targets show none.
- **Inspector sidebar** (right): open by default; selecting a single node or pressing F2 ensures it is open (F2 also focuses the title field). Content states: single selection → property form (§10.2); multi-selection → "N items selected"; empty selection → hint "Select a single item to edit"; repair mode → raw repair/inspection panel. Internally scrollable; width is adjustable by dragging its left handle (or with the separator's keyboard controls; `role="separator"` with px aria values), session-only and remembered when collapsing/re-expanding; the dynamic maximum shrinks with the window so the two tree panes never go below their 280px minimum. Collapsing it gives the panes the full width. Manually collapsing it does not lose selection; selecting a single node reopens it.
- **Status bar** (~24px, single line, 12px text, subtle top border): left side shows transient status messages ("Ready", "Opened …", "Saved", "Sorted 'Bookmarks Menu' — 12 items in 3 sections", "Copied 3 items", brief error summaries) that clear on the next action or after ~5 s; persistent "Repair mode — N errors" stays while applicable. Right side shows document stats and state, separated by thin dividers:
  - file basename (full path + file size in tooltip) and dirty marker ("Modified");
  - node counts: total nodes plus folders / bookmarks / separators (memoized from the document, e.g. `5,190 nodes · 214 folders · 4,712 bookmarks · 264 separators`);
  - active-pane selection: `Left: 3 selected` / `Right: none`;
  - validation badge only when issues exist (`3 errors · 2 warnings`, clickable to open the validation panel).
  Lower-priority segments hide/truncate on narrow windows; full values remain in tooltips.

**About dialog**: centered modal (~360px) with app name, version, one-line description, MIT license/copyright and credits; OK button; Esc/backdrop closes. Styled with the same tokens; no external links required.

**Preferences dialog** (`File → Preferences…`, `Ctrl/Cmd+,`): centered modal with two stacked classic group boxes (`<fieldset>`/`<legend>`) and no tabs. **Appearance** offers a native `<select>` of UI font-size presets — Small (12 px), Compact (13 px), Default (14 px), Large (16 px), Extra large (18 px) — a **Theme** `<select>` with System (default), Light and Dark, and a live preview line; **File saving** offers radios for Indented (2 spaces, default) and Linearized (single line), with a hint that changes apply to future saves only. Changes apply live and persist immediately (no OK/Apply/Cancel; Close, Esc and backdrop close; focus trap; focus restore; inline persistence error). Preferences are application settings, never document state/history/dirty state.

**Preferences persistence**: versioned JSON at the OS user config directory (`${XDG_CONFIG_HOME:-~/.config}/FBM/preferences.json` on Linux, `~/Library/Application Support/FBM/preferences.json` on macOS, `%AppData%\FBM\preferences.json` on Windows), written atomically by Go (`0700` dir, `0600` file, best-effort on non-POSIX). Loaded at bootstrap before the shell renders (no font-size flash); missing file uses defaults silently; malformed/unreadable content falls back to defaults with a non-blocking status warning. Persistence failures keep the session value and show an inline/status error cleared by the next successful save.

**Theme and typography (Slate & Indigo — Option A)**: two app-owned palettes in `tokens.css` keyed by `:root[data-theme="light"]` and `:root[data-theme="dark"]`; `applyPreferencesToDocument` resolves the Theme preference (`system` reads `matchMedia("(prefers-color-scheme: dark)")` and listens for OS changes; `light`/`dark` force the palette) and sets `data-theme` + `color-scheme` on `<html>`. System only selects between the two app palettes; it does not import OS accent/GTK/Qt theme colors. Native OS title-bar chrome still follows the OS appearance when manually overridden. **Light palette**: cool slate surfaces (`#eef1f8` bg, `#ffffff` surface, `#e8edf6` muted, `#f8faff` chrome), text `#1b2233`/`#5d6b82`, border `#d4dcea`, primary accent indigo `#4f46e5` with `#e8ebff` soft tint, folder amber `#d97706`, bookmark indigo, separator slate, opaque violet, semantic green/amber/red. **Dark palette**: deep navy-slate surfaces (`#0e1320` bg, `#151c2c` surface, `#1d2739` muted, `#121827` chrome), text `#e7edf9`/`#9aa8c2`, border `#2b3850`, accent `#8ea2ff` with `#1c2a52` soft tint, amber folders, indigo bookmarks, etc. **Modern accents (restrained)**: thin accent line at the top of the in-window menu bar; tinted menu/toolbar/status/inspector-header chrome; accent-colored toolbar icons; rounded inset tree-row hover/selection with an accent stripe; colored rounded kind-icon chips and kind badges; tinted tag chips; rounded inputs/buttons; soft popover shadows on menus/context menus/dialogs; blurred modal backdrop. No gradients or heavy shadows; overlays carry the only shadows. System UI font stack, **default base 14 px** (`--font-size-ui`, presets 12/13/14/16/18) with rem-based UI metrics relative to the former 13 px baseline; tree row height follows the preset via the shared `rowHeightForFontSize` helper used by both CSS (`--row-height`) and virtualization. Structural horizontal sizes that could overflow the 900×560 minimum window remain px. Monospace only for advanced IDs/JSON values in the inspector. Visible focus rings, ARIA labels/roles, AA contrast, and `prefers-reduced-motion` respected. Icons are bundled inline SVGs; the UI makes no network requests.

### 10.2 Editing and property inspector

The right-side inspector sidebar (§10.1) shows fields for the **single selected node** (selection length exactly 1, independent of cursor position); shows "N items selected" for multi-selection; shows the empty hint when nothing is selected. Field descriptors come from the schema adapter. In repair mode the inspector shows raw-repair fields and repair actions (§11).

**Editable fields (confirmed, D13):**

- **`title`** — bookmark/folder only; single-line text. Any string, empty allowed, **never trimmed**. Read-only/disabled for separators (title must be `""`) and built-in roots (friendly label shown). Soft warning > 4096 chars.
- **`uri`** — bookmark only; URL input with inline validity. Must be non-empty and match `^[A-Za-z][A-Za-z0-9+.\-]*:[^\s]*$`; never auto-normalized; warn (allow) on schemes other than `http`/`https`/`place`; for `place:` show an "advanced Firefox query syntax" note.
- **`tags`** — bookmark only; chip/token editor: Enter/comma adds, Backspace removes, optional autocomplete from the document's tag vocabulary. Trim tags, reject empty/comma/dupes, max 100 chars each, internal spaces allowed, store canonical comma-joined CSV with no spaces after commas, sorted ascending by Unicode code point (deterministic; matches the observed ASCII data); removing all chips deletes the `tags` key.

**Read-only / managed fields (shown in inspector):**

- `type`/`typeCode` — kind badge ("Bookmark", "Folder", "Separator", "Unknown (read-only)"). Type conversion is not an edit.
- `dateAdded`, `lastModified` — formatted local date/time with raw µs tooltip.
- `root` — "Built-in root: …" for the five built-ins; hidden otherwise.
- `guid`, `id`, `index` — hidden under a collapsible "Advanced" section; read-only, copyable.
- `iconUri` — shown read-only in "Extra fields" for bookmarks; no clear/edit action in MVP (D13).
- **Unknown fields** — collapsible "Extra fields (preserved)" read-only key/value list with JSON preview; never modified.
- `children` — not a form field; placeholder "empty folder" when no children.

Commit on blur/Enter; Esc reverts. Validation errors are shown inline and block commit. A single field change on one node = one command; committing without any value change creates no command, no timestamps and no history entry. "Save" first commits any pending valid editor state; if pending editor input is invalid, Save is blocked and focus moves to the offending field. Save is also unavailable while the document has error-severity validation issues.

## 11. Schema profile (delegated report, reviewed)

The schema subagent identified the document as an **uncompressed Firefox Places bookmarks backup** (format defined by Mozilla source code, not a public standard; automatic backups are usually compressed `jsonlz4`). Its observed claims were independently spot-verified here: 5,190 nodes; 214 folders / 4,712 bookmarks / 264 separators; max depth 6; 13 known fields; unique `guid` (12 chars `[A-Za-z0-9_-]`) and unique `id` (max 8,149); root children indexes `0,1,3,4`; 209 folders with non-empty `children`, 5 without `children`, no `children: []`; all integers ≤ 2^53−1; `lastModified >= dateAdded` everywhere; tags always sorted CSV; 14 duplicate sibling title groups and 10 duplicate URIs; 4 `place:` URIs; compact UTF-8 round-trips byte-identically. Full schema draft, citations, fixtures and the agent's 16 open decisions are summarized here; details available on request.

**Kinds and discriminator:** `type` is authoritative, `typeCode` must agree — `text/x-moz-place` ↔ 1 (bookmark), `text/x-moz-place-container` ↔ 2 (folder), `text/x-moz-place-separator` ↔ 3 (separator). A mismatch between `type` and `typeCode` is a validation **error**. An unknown or missing `type` (not one of the three) makes the node **opaque** — a validation **warning**, not an error: fields read-only, preserved verbatim, movable/copied as a whole subtree, never dropped or silently reclassified. (If an opaque node has `children`, they are preserved as part of its opaque subtree.)

**Field inventory:**

| Field | Type | Applies | Role / editability |
|---|---|---|---|
| `guid` | string `^[A-Za-z0-9_-]{12}$` | all | Primary identity; unique, immutable; app-generated for new/copy; fixed for 5 built-ins (`root________`, `menu________`, `toolbar_____`, `unfiled_____`, `mobile______`). Read-only. |
| `title` | string | all | **Editable** for bookmarks/folders; `""` read-only for separators; built-in roots show friendly labels. Never trimmed. |
| `uri` | string | bookmarks only | **Editable**; required, scheme regex, no normalization; `place:` warning. |
| `tags` | string (CSV) | bookmarks only, optional | **Editable** chip editor; canonical sorted, trimmed, deduped, ≤100 chars/tag, internal spaces allowed; key omitted when empty. |
| `iconUri` | string | bookmarks only, optional | Read-only in MVP (favicon hint; 23/4,712 nodes); preserved, deep-cloned on copy. |
| `type` + `typeCode` | string + int | all | Discriminator; read-only; must match. |
| `index` | int ≥ 0 | all | Derived; recomputed from array position on save. On load, child indexes must be strictly increasing in array order (gaps allowed); disagreement is a repair error. Hidden. |
| `dateAdded` | int (µs epoch) | all | Set at creation; preserved on move; reset to now on copy. Read-only. |
| `lastModified` | int (µs epoch) | all | Updated to now on the mutated/moved/copied node and its direct parent(s), clamped ≥ `dateAdded`. Read-only. |
| `id` | int ≥ 1 | all | Legacy numeric key; unique; preserved on move; new IDs for every node of a copy from the monotonic high-water mark; gaps never reused. Hidden. |
| `root` | enum marker | 5 built-ins only | Immutable; 1:1 with guid: `placesRoot`, `bookmarksMenuFolder`, `toolbarFolder`, `unfiledBookmarksFolder`, `mobileFolder`. |
| `children` | array of nodes | folders only, omitted when empty | Structural only; array order is authoritative; non-empty when present. |
| unknown keys | any JSON | any node/root | Preserved verbatim, read-only, deep-cloned on copy; never reinterpreted. |

**Structural rules:**

- Document root is the folder `root________` with `root: "placesRoot"`. The four built-in folders (`menu________`/`bookmarksMenuFolder`, `toolbar_____`/`toolbarFolder`, `unfiled_____`/`unfiledBookmarksFolder`, `mobile______`/`mobileFolder`) are identified by guid + root marker and must exist under the root. Built-in root nodes cannot themselves be moved, reordered, deleted, copied, or supplemented as root-level nodes; their contents are fully editable/movable/copied/deletable subject to D14, including the approved separator/folder insertion commands.
- **Root compatibility is not overstrict:** Firefox's importer skips root children without children and ignores unrecognized root guids, and filters legacy `tagsFolder` nodes. Therefore extra/legacy root-level nodes (e.g. `root: "tagsFolder"`) are preserved read-only with a warning, not treated as errors; a **pre-existing empty built-in root** loads and saves with a warning (Firefox skips it on import) and is not a save blocker. D14 is a **mutation guard only**: user operations cannot move/cut/delete the last child out of a built-in root.
- Empty folder = no `children` key; `children: []` is tolerated on load and normalized away on save.
- Sibling titles and URIs need not be unique (duplicates exist in the real data). No `"(copy)"` suffix on copy.
- Cycles are rejected before mutation. Depth guard ~64; no hard node cap (soft warnings beyond ~20k nodes / depth 15).
- Copy: fresh `guid` + `id` for every node in the subtree, fresh `dateAdded`/`lastModified`, no `root`, content/unknown fields deep-cloned. `place:` query values that reference a copied guid are rewritten through the old→new guid map (`parent=<guid>` parameters; e.g. "Recently Bookmarked" scoped to a copied folder now points to the copy). References to guids outside the copied subtree, other query forms, and references embedded in unknown fields remain untouched (residual documented limitation; Firefox restore still treats unsupported queries gracefully).
- Move/reorder: identity and content preserved; only affected parents/nodes get `lastModified` bumped and indexes recomputed on save.

**Validation, warnings, repair mode:**

- **Not loadable (no repair mode; clear error, previous document kept):** pre-scan findings (duplicate keys in an object, integer-valued number tokens outside `±(2^53−1)`, non-finite values); unparseable/truncated JSON; compressed `mozLz40`/`.jsonlz4` input (unsupported-format message); top-level value not a JSON object.
- **Errors on the `RawDocument` (block save; document opens in repair mode):** wrong/missing document root (`root________`/`placesRoot`); missing required fields or wrong field types; `type`/`typeCode` mismatch; forbidden field on a kind (e.g. `uri` on folder, `children` on bookmark, `root` on non-built-in); invalid guid format, duplicate guid, duplicate/invalid id; invalid timestamps (`lastModified < dateAdded`, negatives) and **any number outside the safe-integer range anywhere in the document** (whole-document post-parse check); invalid `index` or index order disagreeing with array order (strictly increasing required, gaps allowed); invalid tags/uri; malformed `children` entries; broken built-in-root structure (missing built-in root, wrong root marker on a built-in guid); built-in root at the wrong depth.
- **Warnings (do not block):** unknown/opaque node kinds; legacy/extra root-level nodes such as `root: "tagsFolder"`; pre-existing empty built-in roots; `children: []`; non-canonical tag order; index gaps (including the root's `0,1,3,4`); unknown fields anywhere.
- **Repair mode operates on `RawDocument` occurrences** (never on the guid-keyed normalized map), so duplicate guids, missing guids, malformed children and bad roots stay individually addressable and visible.
  - Allowed while errors exist: navigation, expand/collapse, selection, inspection, the validation/error panel, **targeted field edits that fix invalid fields** (e.g. correcting an invalid `uri`, `tags`, or `title` in the inspector), and explicit repair actions with a change summary (synthesize missing guid/id, regenerate later duplicate guid/id, fix `typeCode` from `type`, set root markers from guid, omit `[]`, reorder by `index` or re-index by array order, canonicalize tags, remove/fix invalid structural entries where offered).
  - Blocked while errors exist: structural mutations (DnD, cut/copy/paste, sort), Save/Save As.
  - Unfixable error-severity issues leave the document inspectable but read-only/unsavable, with the reason shown — no dead-end "repair" promises.
  - Repair actions and targeted repair edits are undoable within repair mode. When the last error clears, the raw document is projected into `DocumentState`; repair history and clipboard are reset and the normal editing UI takes over. (Nothing invalid is silently rewritten — D9.)
- No-op save writes nothing. Any save builds the normalized candidate first, validates the candidate, then serializes (§7).
- **Raw-text pre-scan (D10 reopened — implemented in MVP):** before `JSON.parse`, a single-pass JSON-aware tokenizer (`prescan.ts`) scans the raw text and fails closed on two integrity hazards:
  - **Duplicate object keys** in the same object, compared as decoded JSON strings (so `"title"` and `"\u0074itle"` collide). Reported with decoded key and JSON Pointer path; strings containing braces/quotes/escapes are tokenized correctly, as are nested objects and arrays.
  - **Integer-valued number tokens outside `±(2^53−1)`** (including exponent forms such as `1e20` that evaluate to unsafe integers) and non-finite values. Safe boundaries (`9007199254740991`, `-9007199254740991`) pass; `9007199254740993` and `9007199254740992` fail.
  - Result: any finding makes the document **not loadable** — a clear error lists the offending keys/values with paths (and line/column), and the previous document stays open unchanged. Nothing lossy is ever parsed into the editing model or saved. This is fail-closed, not repair mode (the original key/value cannot be recovered without a lossless parser).
  - The same pre-scan runs as a final sanity check on serialized output before write (guards against regressions); it should never trigger on model-produced JSON.
  - Float/decimal lexeme normalization (e.g. `1.0` → `1`, escape-spelling changes) for values that are not integer-valued tokens remains an accepted, documented JS round-trip limitation (not present in the example). Full lossless parsing is still a future upgrade if ever needed.
  - Defense in depth: the post-parse whole-document safe-integer check remains as a second line of defense for values produced or mutated in memory.

**Save format (D6 revised for Preferences):** user-selectable in Preferences, default **Indented (2 spaces)** = `JSON.stringify(candidate, null, 2) + "\n"`; optional **Linearized (single line)** = `JSON.stringify(candidate) + "\n"`. Both are raw UTF-8 (no BOM) with a trailing newline and are loadable by Firefox (JSON whitespace is insignificant to its importer; verified by the Firefox restore acceptance suite); existing nodes keep original key order, new nodes use canonical observed order, unknown keys appended last. Both go through the same normalized candidate validation, output pre-scan, atomic write, backup and fingerprint pipeline. The chosen format applies to the next actual Save/Save As (changing it never rewrites or marks the current document dirty; clean same-path Save is still a no-op). No-op save writes nothing; output is deterministic per format (edit → save → reopen → save yields identical bytes). Save As status reports `Saved 2-space indented copy to …` or `Saved linearized copy to …`; same-path Save reports `Saved <path>`.

## 12. File handling and app behaviour

- **Open**: native open dialog filtered to `*.json`; Go returns raw bytes + fingerprint (size, mtime, SHA-256). Frontend detects compressed input (`mozLz40\0` / `.jsonlz4`) and shows "compressed Firefox backup not supported; export/uncompress first". Otherwise run the **raw-text pre-scan** first: duplicate object keys or unsafe integer-valued number tokens → clear fail-closed error listing key/token + path, previous document kept (nothing is parsed or loaded). If the pre-scan passes, `JSON.parse` once into `RawDocument` (occurrence tree) and validate: unparseable JSON or non-object top level → clear error, previous document kept; parseable object with errors → repair mode on `RawDocument`; valid → project to `DocumentState` and reset clipboard/history. Accepting a CLI file-path argument is kept; OS file-drop onto the window is not required for MVP. Opening another document clears history, clipboard and per-document view state.
- **Save (same path)**: if document is valid and dirty: commit pending valid editor input → build normalized candidate (indexes, no empty `children`) → validate candidate → serialize in the preferred format (default 2-space indented; optional linearized) → pre-scan serialized text as a final integrity sanity check → Go verifies current fingerprint (size/mtime/SHA-256) matches the load/last-save fingerprint (on mismatch: warn and require confirmation/reload) → Go creates a **mandatory** unique timestamped backup next to the target (e.g. `<name>.backup-<UTC timestamp>`; collision-checked; if backup creation fails, abort the save) once per session/target → Go writes temp file in same directory, fsync, rename over target, fsync directory on Unix. Errors leave the original intact, keep dirty state, and show a non-destructive message. If not dirty, same-path Save writes nothing.
- **Save As**: always writes the current valid document to the newly chosen path (even if clean), using the preferred save format, creates no overwrite backup for a new file, sets `filePath`/fingerprint, marks the saved revision clean, and resets the per-target backup flag. If the chosen target already exists and was not loaded from there, treat it as an overwrite: fingerprint confirmation + backup apply. Save As status text is format-aware (`Saved 2-space indented copy to …` / `Saved linearized copy to …`).
- **Dirty state**: `dirty` means the current history revision differs from the saved revision marker. Shown in window title/header; undoing back to the saved revision marks clean; any mutation (including a new edit after undo) marks dirty. Closing or opening another file with unsaved changes prompts Save / Discard / Cancel. Save disabled when not dirty, when errors exist, or when pending editor input is invalid (focus moves to the field).
- **Application preferences**: stored outside the document in the OS user config file, loaded at bootstrap before the shell renders, never part of document snapshots/history/dirty state, and preserved across open/close/repair transitions. Changing font size or save format applies immediately and persists atomically; changing save format does not rewrite the current document or save it.
- **Deferred post-MVP** (review finding): recent-files list, window-geometry persistence, single-instance forwarding/file association. **Pane state (expanded sets, selection, cursor) is session-only in MVP**; per-document persistence in app settings is post-MVP (confirmed, D7). UI state is never stored inside the JSON document.
- No autosave in MVP.

## 13. Testing strategy

- **Model/validator unit tests (Vitest)**: operations with injected clock/guid/id generators (reorder, reparent, copy subtree, cut/paste, edit title/uri/tags, sortFolderChildren, resolveDrop, delete planning/operation, separator insertion, folder-inside creation, Open-URI classification), cycle and built-in/root guards, multi-selection reconciliation, cursor-vs-selection command targets, undo/redo exact restoration (identities, timestamps, selection/cursor; expansion reconciled by ID), `nextId` high-water mark across undo/redo, clipboard invalidation rules, dirty tracking against saved revision, no-op edit/move/drop, candidate-then-validate save pipeline, preferences parse/serialize/row-height helpers, indented vs linearized exact output with prescan/validation parity, preferences load/persist/error handling and CSS variable application.
- **Raw pre-scan tests**: duplicate keys in the same object (top-level and nested), escaped-equivalent keys (`"title"` vs `"\u0074itle"`), same key in different objects (allowed), strings containing braces/brackets/quotes/escaped quotes (no false positives), nested arrays/objects; integer boundary cases `±9007199254740991` (allowed) vs `±9007199254740992`, `9007199254740993`, `1e20`, `-1e20` (rejected), non-finite overflow; float tokens (`1.5`, `1.0`, `1e-3`) allowed; findings include decoded key/value and JSON Pointer path (+ line/column); findings block load and leave previous document untouched; serialized output of the model passes the sanity pre-scan; performance on a 20k-node / multi-MB document (single pass, linear).
- **Sorting tests**: no separators (whole list sorted); one/multiple separators (each section sorted, separators stay at same indices, no crossing); leading/trailing/consecutive separators (empty sections); sections of length 0/1; equal titles and untitled nodes keep relative order (stable); missing/non-string titles; collation cases (case/accent/numeric, injected fixed locale); already-sorted no-op (no undo entry, no timestamps); parent + moved children `lastModified` only; built-in root contents sortable while built-in roots stay locked; leaf/opaque/document root not sortable; selection/cursor stay on guids in both panes; undo/redo restores order and timestamps.
- **Schema fixtures (synthetic and programmatic)**:
  - valid: shared `testdata/bookmarks-sample.json` (300 fictional nodes with 0 errors; root index gap normalized on save; 2-space output re-parses equivalently and passes Firefox restore), minimal doc, one node of each shape, unknown fields deep-cloned on copy, opaque node kinds (with and without children, with/without guid), lenient-load cases (pre-existing empty built-in root, legacy `tagsFolder`, extra root-level node, `children: []`), unusual text (`& < >`, trailing NBSP, emoji), duplicate titles/URLs, `lastModified == dateAdded`, 20k-node/depth-15 synthetic envelope;
  - repair/invalid: duplicate guids, duplicate ids, missing guid, bad/missing root marker, top-level non-object, array order vs `index` disagreement (both directions), malformed `children`, type/typeCode mismatch, forbidden fields, invalid tag/uri/timestamp, unsafe number > 2^53−1 (blocked pre-scan and post-parse), duplicate JSON keys (blocked pre-scan, previous document kept), `__proto__` keys, compressed `mozLz40` input (not loadable);
  - operations: reorder, cross-folder move, subtree move preserving descendants, invalid moves, last-child-out-of-built-in blocked for move/cut but copy allowed, copy bookmark/folder (fresh guids/ids/timestamps, no title suffix), `place:parent=<copied guid>` rewritten on copy while external refs stay untouched, copy into own subtree rejected, ID collision retry, cut/paste multi-node, delete leaf/subtree with strict lock/D14 atomicity, separator-delete sorting, surviving dangling `place:` references, empty-folder save normalization, clipboard staleness invalidation, invalid edits, undo/redo across mixed ops, dual-pane consistency, save atomicity/failure, mandatory backup failure aborts save, Save As over existing vs new path, undo-to-saved dirty clearing, save candidate validation, no-op save & deterministic output, schema-evolution round-trip.
- **Component tests**: shell layout (menu bar, toolbar, workspace, status bar), menu keyboard navigation and disabled-state sync with commands/toolbar buttons, status-bar messages/stats/dirty/validation badge, inspector open/collapse states (single/multi/empty), theme tokens present for light and dark; row rendering, selection interactions, cursor-vs-selection inspector/edit targets, collapse reconciliation (chevron/Enter/Left), inspector validation, chip editor, context menu (all row kinds, multi-item keyboard navigation, accessible disabled reasons, originating-pane focus, pending URI drafts, outside click/Esc/resize invalidation), keymap dispatch, delete confirmation/focus/modal/repeat behavior, validation/repair panel on raw occurrences (including duplicate guids still visible), repair allowed/blocked operations.
- **E2E (Playwright)**: frontend against fake `FileProvider` in Chromium and WebKit; pointer DnD, multi-select, keyboard shortcuts, copy/paste, delete/confirmation/undo/redo, sorting via folder context menu (including separators and separator deletion), Open/Add context actions with fake launcher recording/failure, separator undo/redo and save payload checks, and New folder inside creation from collapsed/expanded folders and built-in roots with default title, selection/inspector/tree focus, originating pane, keyboard flow, undo/redo/dirty tracking and exact empty-folder save payload. Playwright is **not** a substitute for real WebViews — the Milestone 1 spike and per-OS smoke checklist cover WebKitGTK/WebView2/WKWebView.
- **Go tests**: atomic save + mandatory backup + directory fsync, backup-failure abort, SHA-256/mtime/size fingerprint and external-change detection, candidate bytes written verbatim, service methods; preferences missing-file, roundtrip, directory/file permissions, invalid UTF-8 rejection and temp cleanup; Firefox shared URI vectors, explicit `place:` rejection, exact-path/bare-name overrides, discovery/preflight, direct arguments and process start/reaping, with macOS/Windows compile checks.
- **Firefox restore acceptance test**: save representative outputs from the app (edit, move, copy with rewritten `place:` refs, sorted folders with separators, repaired document, linearized single-line output, delete with a surviving dangling `place:` reference, separator insertion with GUID/type/order verification, and empty-folder creation with GUID/title/type/parent/order verification) and restore each into a disposable Firefox profile (manual or scripted with a throwaway profile) to confirm real importer acceptance — an app-side "importability validator" alone is circular.
- **Real-WebView DnD spike (Milestone 1)**: pointer drag/drop in an actual Wails window on each available OS — modifiers, hover-expand timing, auto-scroll, cross-pane drop, invalid cursor — before building the DnD milestone.
- **Manual per-OS smoke checklist**: native dialogs, shortcut modifiers, menu events, packaging. Do not automate native dialogs.

## 14. Project layout

```
FBM/
  main.go
  VERSION                  # authoritative application version
  internal/docsvc/        # service.go, preferences.go, atomic_write.go, fingerprint.go, tests
  internal/firefox/       # HTTP(S) URI validation, per-OS discovery/preflight, launcher, tests
  frontend/
    src/
      main.tsx, App.tsx
      generated/          # generated APP_VERSION constant from root VERSION
      model/              # types.ts, store.ts, commands.ts, operations.ts,
                          # selection.ts, clipboard.ts, history.ts, sort.ts, dnd.ts,
                          # delete.ts (target resolution/planning; deleteNodes in operations.ts),
                          # deletePresentation.ts (shared dialog/status formatting),
                          # separator.ts, folder.ts, openInFirefox.ts (pure context-action helpers),
                          # preferences.ts (pure model/parse/serialize/row height),
                          # layout.ts (inspector/pane resize constants + clamping)
      schema/places/      # prescan.ts (raw-text integrity scan), raw.ts
                          # (RawDocument/occurrences), adapter.ts, kinds.ts,
                          # identity.ts, fields.ts, validate.ts, repair.ts,
                          # serialize.ts, references.ts, separator.ts, folder.ts, openUri.ts, fixtures/
      ui/                 # AppShell, MenuBar, Toolbar, StatusBar, Workspace,
                          # Splitter, InspectorResizer, Pane, TreeRow, Inspector, TagEditor,
                          # ContextMenu, AboutDialog, PreferencesDialog, DeleteConfirmDialog,
                          # preferencesApply.ts, ValidationPanel, RepairPanel,
                          # dialogs, tokens.css (theme variables), icons.tsx
      dnd/                # pointer drag sources/targets, DragPreview, DropIndicator,
                          # auto-scroll, hover-expand (dnd-kit wrapper or custom)
      keys/               # keymap.ts, platform.ts
      platform/           # fileProvider.ts (incl. preferences + Firefox transport), wails.ts, fake.ts
    e2e/                  # browser flows incl. delete.spec.ts, contextMenu.spec.ts,
                          # folderCreation.spec.ts
    scripts/              # generate-sample-fixture.mjs, sync-version.mjs,
                          # m9-firefox-acceptance.mjs
  testdata/               # shared synthetic Places fixture + documentation
  build/                  # Wails build assets (generated)
  Taskfile.yml             # canonical Wails build/test tasks
  Makefile                 # Wails wrappers + version sync/check targets
```

## 15. Milestones

Each milestone ends with green tests and a runnable app (`wails3 dev`).

1. **Scaffold + risk spike + vertical slice**: Wails v3 React-TS project pinned, Taskfile verified on dev OS; folder structure; FakeFileProvider; Vitest + Playwright harness; example fixture loaded. Vertical slice: Go service opens the example via native dialog returning raw bytes + fingerprint, UI displays raw node count, Save As writes a 2-space indented atomic copy. **Real-WebView pointer DnD spike** in an actual Wails window on each available OS (modifiers, hover-expand timing, auto-scroll, cross-pane drop) to confirm dnd-kit vs custom pointer layer before committing to the DnD stack.
2. **Places raw layer + pre-scan + adapter + model**: raw-text pre-scan (duplicate keys, unsafe integer tokens; fail closed), `RawDocument` occurrence parse, validation (errors/warnings), repair planner and repairs, projection to `DocumentState`, serialization; kind discrimination; injected guid/id/timestamp generators; operations (including `sortFolderChildren`, `resolveDrop`, copy reference rewriting) + undo/redo + selection/clipboard helpers with unit tests from the fixture suite.
3. **Application shell + read-only dual-pane tree UI**: implement §10.1 chrome and theme tokens — in-window menu bar (File/Help), toolbar (Open/Save/Save As/About), workspace layout with resizable splitter, status-bar skeleton (messages/stats/dirty/validation), collapsible inspector sidebar shell; expandable full-tree panes rooted at the document root (built-ins as top-level rows), per-pane expand/collapse (mouse + keyboard), visible-row flattening, indentation/badges/friendly labels, single + multi-selection with pruning and collapse rules, cursor-vs-selection command targets, active pane, keymap foundation. **Benchmark** 20k nodes fully expanded in both panes (render/update time, undo memory) and decide virtualization/history representation before DnD.
4. **DnD**: pointer-event implementation chosen in Milestone 1; `resolveDrop` + tree-row reorder/reparent (before/after/into append), hover-to-expand, cross-pane move, multi-drag with selection pruning, indicators, auto-scroll, locked-target/D14 rules, keyboard reorder equivalents; E2E coverage.
5. **Clipboard, undo/redo UI**: cut/copy/paste with dimming, copy snapshots, cut invalidation, fresh identity generation on paste (high-water mark outside history), undo/redo shortcuts, selection/cursor restoration, dirty tracking against saved revision.
6. **Folder sorting**: in-app context menu on folder rows (right-click, Shift+F10/Menu key), "Sort by title" command, separator-delimited section sorting, timestamp/undo/selection behavior, E2E coverage.
7. **Editing + validation/repair UX**: inspector sidebar states (single/multi/empty) with title/uri/tags (chip editor), read-only/managed fields and "Extra fields", inline validation, commit/revert; validation error panel and repair mode on raw occurrences with targeted field fixes and explicit repair actions; allowed/blocked operations in repair mode.
8. **File lifecycle core + wiring**: Go DocumentService (dialogs, 2-space indented save, atomic write, mandatory unique timestamped backup with abort-on-failure, SHA-256/mtime/size external-change detection), open/save/save-as semantics (candidate validation, Save As overwrite rules), dirty prompts, compressed-backup detection, error handling; wire menu bar, toolbar buttons, title-bar dirty marker, About dialog and status-bar stats/messages to real commands. (Recents, window geometry, single-instance are post-MVP.)
9. **Firefox acceptance + packaging**: real Firefox restore test of representative saved outputs in a disposable profile; macOS/Windows/Linux packaging smoke, signing/notarization documented, cross-OS manual checklist incl. real-WebView DnD and 20k-node performance check.
10. **Preferences + theme (implemented addendum, 2026-12-26)**: File → Preferences… (`Ctrl/Cmd+,`) modal with stacked classic Appearance/File saving group boxes; configurable UI font size presets (default 14 px) scaling rem typography and tree virtualization row height; Theme selector (System/Light/Dark) applying the Slate & Indigo light/dark palettes live via `data-theme` and persisting; indented/linearized save-format preference wired through Save/Save As and status text; Go `PreferencesService` atomic persistence at the OS user config directory with safe defaults/warnings; modern-accent visual refresh (§10.1); unit/component/e2e/Go tests and a linearized Firefox restore acceptance case.
11. **Delete operation (implemented 2026-12-27)**: schema-owned `place:` reference detection; strict atomic target planning and subtree deletion with lock/D14 guards; plain Delete plus macOS tree Backspace; large-delete confirmation; exact count/warning status; dual-pane reconciliation and narrow expansion restoration across undo/redo; unit/component/Playwright coverage and a seventh Firefox restore case with a surviving dangling `place:` reference. Full requirements: `docs/delete-feature-plan.md`. Verification on 2026-12-27: `make check` passed (typecheck, Go tests, 314 Vitest tests, 32 Chromium tests), `make build` passed, and all seven Firefox restore cases passed.
12. **Non-folder context-menu actions (implemented 2026-12-29)**: all non-folder rows expose Open in Firefox and Add separator below with per-command availability; shared multi-item keyboard/accessibility and uniform originating-pane focus/active policy; separator-only D2 exception with atomic identity allocation and undo/redo; native no-shell HTTP(S)-only Firefox discovery/launcher with `place:` explicitly disabled after the compatibility spike and maintainer scope revision; intentional test updates, Playwright coverage, and an eighth Firefox restore case. Full requirements: `docs/context-menu-feature-plan.md`. Verification on 2026-12-29: `make check` passed (typecheck, Go tests, 387 Vitest tests, 35 Chromium tests), `make build` passed, all eight Firefox restore cases passed, and macOS/Windows launcher test packages compiled. Real-WebView/per-OS launcher checks remain unrun.
13. **New folder inside (implemented 2026-12-29)**: folder rows expose **New folder inside** before **Sort by title**, appending one canonical empty `New folder` (duplicates allowed, no dialog/focus/numbering) to the clicked folder's last child, including built-in-root contents; schema factory + pure planning/operation with atomic validation/allocation and one **Add folder** undoable command; originating-pane activation/auto-expansion/selection and inspector opening with tree focus and pending-editor cleanup; dual-pane reconciliation and clipboard preservation; intentional focus updates, RTL/model/Playwright coverage, and a ninth empty-folder Firefox restore case. Verification on 2026-12-29: `make check` passed (version check, typecheck, Go tests, 405 Vitest tests, 38 Chromium tests), `make build` passed, and all nine Firefox restore cases passed with Firefox 162.0.2 (`create-empty-folder`: 4,539 input bytes, 7 bookmarks, 15 nodes). Real-WebView/per-OS manual checks remain unrun.

## 16. Decisions

### 16.1 Sorting (confirmed)

- A folder can be sorted by title via a context-menu action on that folder.
- Only the **direct children** of that folder are affected (not recursive).
- **Separators split the children into sections; each section is sorted independently; no item crosses a separator.** Separators keep their positions and order.
- The resulting order is persisted in the document (the `children` array; `index` recomputed on save); it is not a view-only sort.
- Stable alphabetical sort by raw `title`; default collation `Intl.Collator(locale, { numeric: true, sensitivity: 'base' })` (injectable comparator for tests). See §7.1 for algorithm, timestamps, undo, selection behavior and no-op rules.

### 16.2 Confirmed

| # | Decision | Confirmed outcome |
|---|---|---|
| UI | Shell & look | **Classical minimal shell with modern accents**: in-window custom menu bar (File: Open…, Save, Save As…, ─, Preferences…, ─, Quit; Help: About), toolbar (Open/Save/Save As + About; no Preferences button), two tree panes + resizable splitter, right collapsible resizable inspector sidebar, single-line status bar; Slate & Indigo light/dark palettes selectable via Preferences Theme (System/Light/Dark), accent tint highlights, rounded rows/chips, local inline SVG icons. Details §10.1. |
| PREF | Preferences | **File → Preferences… (`Ctrl/Cmd+,`) modal with two stacked group boxes (Appearance, File saving)**, no tabs; UI font size presets 12/13/14/16/18 px (default 14 px) scaling the UI and tree virtualization row height live; Theme selector System (default)/Light/Dark applying the Slate & Indigo palettes live via `data-theme`; save format Indented (2 spaces, default) or Linearized (single line) for future Save/Save As only; not document state/history/dirty; atomic JSON at OS user config `FBM/preferences.json`; missing defaults silently, malformed/unreadable defaults + warning, persistence failure inline/status without losing session value. Details §10.1 and `docs/preferences-plan.md`. |
| SORT | Folder sorting | **Context-menu "Sort by title" on a folder; direct children only; separators split the folder into sections, each sorted independently with folders first then non-folders by title (Firefox-like); separators stay fixed; persisted order; one undoable command.** Details §7.1 / §16.1. |
| CTX | Non-folder context actions | **Approved 2026-12-29:** all non-folder rows show Open in Firefox and Add separator below with independent availability; shared accessible multi-item menu and uniform originating-pane focus/active policy; HTTP(S)-only opening with `place:` explicitly disabled after the failed spike/maintainer decision; separator creation always inserts at targetIndex+1 with fresh identities and one undoable command. Details §7.2 and `docs/context-menu-feature-plan.md`. |
| FOLDER | Folder creation | **Approved 2026-12-29 (D2 revised):** folder rows show **New folder inside** before Sort by title; appends one canonical empty folder titled exactly `New folder` as last child, including inside built-in roots, with no dialog/focus/numbering and duplicates allowed; fresh identities/timestamps, clamped parent timestamp, atomic validation/allocation, one **Add folder** undoable command, dual-pane originating focus/selection and save normalization. Details §7.3. |
| D0 | Document profile scope | **Firefox Places bookmarks-backup editor only.** Unknown fields and opaque nodes are preserved, but no generic JSON-tree profile in v1. |
| D2 | Delete/create nodes | **Revised 2026-12-27 and 2026-12-29: Delete is implemented; creation through “Add separator below” and single-folder creation through “New folder inside” are approved; all other creation remains out of scope.** Delete semantics are in `docs/delete-feature-plan.md`; separator semantics are in §7.2 and `docs/context-menu-feature-plan.md`; folder creation semantics are in §7.3. |
| D1 | Pane presentation | **Expandable tree panes**: both panes show the full document tree rooted at the document root (built-ins as top-level rows), each with independent expanded set, selection, cursor and scroll; no per-pane location/breadcrumb in MVP. |
| D3 | Batch editing | **Edit only on single selection**; multi-selection shows "N items selected". |
| D4 | Built-in roots | **Locked themselves** (no move/reorder/copy/delete/supplement as root-level nodes) with **friendly UI labels** derived from `root`; stored titles untouched; contents remain editable, including approved child insertion commands. |
| D5 | `index` normalization | **Normalize on save**: `index = position` for every container, including root children `0,1,3,4` → `0,1,2,3`. |
| D6 | Save format and backup | **Default 2-space indented, human-readable JSON; user-selectable Linearized (single line) via Preferences** (both join `JSON.stringify` with trailing newline, loadable by Firefox). No-op same-path save writes nothing; Save As always writes. One unique timestamped backup before first overwrite per session/target; backup failure aborts the save. (Intentionally revised by the user for Preferences; see §11/§12.) |
| D7 | Pane state persistence | **Session-only in MVP**; persisting pane view state (expanded sets, selection, cursor) per document in app settings (keyed by file path, fallback to guids) is post-MVP. Never inside the JSON document. |
| D8 | Copy naming | **No `"(copy)"` suffix**; duplicate titles allowed. |
| D9 | Invalid-document load posture | **Repair mode**: load, inspect, block save, explicit repair actions; nothing silently rewritten. |
| D10 | Raw-text pre-scan (reopened after review) | **Pre-scan implemented in MVP**: before `JSON.parse`, duplicate object keys and integer-valued number tokens outside ±(2^53−1) (plus non-finite values) fail closed with a clear error and the previous document kept. Runs on input and as a sanity check on serialized output. Post-parse safe-integer check retained as defense in depth. Float/escape lexeme normalization remains a documented limitation. |
| D11 | Compressed backups | **Not supported**; detect `mozLz40`/`.jsonlz4` and show a clear message. No decompression. |
| D12 | Drag modifier | **Drag moves by default**; platform-standard copy modifier while dragging: Ctrl (Windows/Linux), Option/⌥ (macOS). |
| D13 | Editable fields | **Only `title`, `uri`, `tags`.** `iconUri` read-only; `type`/`typeCode`, `guid`, `id`, `index`, `root`, timestamps app-managed/read-only. |
| D14 | Empty built-in root | **Block** moving/cutting/deleting the last child out of a built-in root with a clear message. Pre-existing empty built-in roots load and save with a warning only (Firefox skips them on import). |

### 16.3 Still open

None. All decisions and the sorting requirements are resolved.

## 17. Risks and mitigations

- **Sorting edge cases**: separator detection is by node kind, never by empty title; sections keep their lengths so separators stay at their indices; stable sort preserves tie order for duplicate titles and untitled nodes; already-sorted folders are no-ops. Collation uses an injectable `Intl.Collator` (fixed locale in tests); sorted order is persisted so locale differences across machines cannot reorder a saved file.
- **Profile lock-in**: v1 is Firefox Places-specific (confirmed, D0). Unknown fields, opaque nodes and the adapter boundary keep the code clean, but generic JSON support is not a v1 feature.
- **Wails v3 maturity**: stabilized Oct 2026 and moving weekly — pin version, keep Wails-specific code in `main.go` + `internal/docsvc` + `platform/wails.ts`, avoid nightlies.
- **Linux WebKitGTK baseline & WebView differences**: target Ubuntu 24.04+/Debian 13+. Pragmatic drag-and-drop (native HTML5 DnD) was rejected; pointer-event DnD avoids cross-WebView native DnD quirks, but real-WebView behavior is confirmed by the Milestone 1 spike (WebKitGTK/WebView2/WKWebView), not by browser Playwright runs alone.
- **Round-trip fidelity**: raw byte transport in Go, raw fields preserved in TS, deterministic serialization in the chosen format (default 2-space indented; optional linearized single line), atomic save, fixtures asserting semantic round-trip of the original and survival of unknown fields across edits/copies. First save re-formats the original compact file to the chosen format (intended). The raw pre-scan fail-closes on duplicate keys and unsafe integer tokens before parse; post-parse safe-integer validation stays as defense in depth; float/escape lexeme normalization is documented as the remaining accepted limitation. JavaScript object enumeration can reorder numeric-like keys inside unknown field objects (e.g. `"2"`/`"1"`); preserving that would require a lossless parser and is an accepted residual limitation alongside float/escape lexeme normalization.
- **Firefox import compatibility**: preserve `type`/`typeCode`, canonical `index` order, `lastModified >= dateAdded`, built-in root structure, valid guids/ids on copy, and rewritten `place:` references; D14 guards emptying built-in roots via user operations while pre-existing empty roots/legacy root nodes load with warnings. Acceptance is verified by real Firefox restore tests, not only by an app-side validator. Delete leaves surviving dangling `place:` references unchanged, warns without blocking, and has a dedicated real-Firefox round-trip case. Created empty folders omit `children` on save and have a dedicated real-Firefox restore case verifying GUID/title/type/parent/order.
- **Repair mode scope and representation**: repair operates on a raw occurrence tree so duplicate guids/malformed structure remain addressable; allowed operations are limited to inspection, targeted field fixes and explicit repairs until errors clear. Keep repair surface pragmatic; unfixable documents stay read-only/unsavable rather than pretending repair is possible. Raw repair history ends when the document is projected to the normalized store.
- **Lossless-parse residual risk**: duplicate object keys and integer-valued tokens outside the safe range are now rejected by the raw pre-scan before parsing. Remaining limitations are float/decimal lexeme normalization and escape-spelling changes for already-safe values (semantically equivalent under IEEE-754/JSON), which are documented; revisit a lossless parser only if byte-exact preservation of those becomes a real requirement.
- **Multi-select/DnD edge cases (tree panes)**: pure operations + thorough unit tests for ancestor/descendant selection pruning, hidden-selection removal on collapse, drop-before/after siblings with built-in guard, cycle/self-drop checks, locked built-ins, and index math after removing selected subtrees. Hover-to-expand uses a cancellable timer and must tolerate drag cancel/leave. The view-layer additions are localized to `ui/`, `keys/`, `dnd/`, `model/selection.ts`.
- **Preferences persistence, scaling and theme**: malformed/unreadable preferences never block startup (defaults + non-blocking warning), writes are serialized atomically in the OS config directory, and persistence failures keep the session value while surfacing inline/status feedback; font scaling uses root rem sizing plus a shared `rowHeightForFontSize` helper so CSS and tree virtualization stay aligned (no CSS zoom/transform, preserving pointer/DnD/virtualization coordinates). Theme resolution applies `data-theme="light|dark"` + `color-scheme`; System follows `matchMedia("(prefers-color-scheme: dark)")` live while Light/Dark override it; native OS window title-bar chrome still follows the OS appearance when manually overridden (app-owned palettes only, no OS accent import).
- **Firefox launcher compatibility**: default-browser opening is insufficient; native discovery/preflight and direct no-shell arguments are required. HTTP(S) behavior, existing-instance handoff, and per-OS install locations require real-Firefox checks. `place:` resolves against Firefox’s current profile and failed the 2026-12-29 spike, so it is explicitly disabled; future support needs a new proposal. Async launch success does not prove navigation, and Firefox acceptance `SKIP` is not a pass.
- **Scope creep**: no node creation except the explicitly approved separator and single-folder commands (D2 revised 2026-12-29), batch edit, or search. Delete is limited to the approved semantics in `docs/delete-feature-plan.md`; context actions are limited to §7.2–§7.3.
