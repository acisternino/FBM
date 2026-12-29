# Milestone 9 — Firefox restore acceptance, packaging and release checklist

> **Status:** Historical acceptance record, not a current cross-OS release
> certification. The original automated results used a local 5,190-node fixture.
> All six original Firefox cases were rerun successfully on 2026-12-26; all
> seven cases, including Delete, passed again on 2026-12-27 with the tracked
> 300-node synthetic fixture; all nine cases, including separator insertion and
> empty-folder creation, passed on 2026-12-29. Packaging names and hashes below
> are historical and must be regenerated before a release. Section 4 remains a
> manual checklist.

Date: 2026-12-26; Delete acceptance updated 2026-12-27; context-menu and folder-creation acceptance updated 2026-12-29. Host used for automated checks: Fedora Linux 45 (x86_64),
Firefox 162.0.2 (`/usr/bin/firefox`), Wails v3.2.0, Go 1.27.5, Node.js 24.22.3,
npm 11.19.1, git 2.98.0, and system Chromium 159 for Playwright (WebKit
binaries were not installed).

## 1. Real Firefox restore acceptance (automated)

Command:

```sh
make test-firefox               # runs: cd frontend && npm run test:firefox
# or directly:
cd frontend && npm run test:firefox
```

Script: `frontend/scripts/m9-firefox-acceptance.mjs`. The default input is the
tracked synthetic `testdata/bookmarks-sample.json`; no personal bookmarks file
is required. Environment overrides: `FBM_EXAMPLE_PATH` (optional alternative
uncompressed Places backup), `FIREFOX_BIN` (default `firefox`), and
`FBM_MARIONETTE_PORT` (default `2828`). `--keep` retains the generated outputs
and disposable profiles under a temp directory for inspection; by default the
temp directory is removed.

The script reads its input fixture **read-only** and generates nine
representative saved outputs through the actual FBM schema/model/save pipeline
(`loadPlacesBackup`, `editNode`, `moveNodes`, `copyNodes`, `deleteNodes`,
`insertSeparatorBelow`, `insertFolderInside`, `sortFolder`,
`applyRepair`/`applyRawFieldEdit`, `projectToDocument`, `prepareSave`):

1. **edit** — title (Unicode `✓ café 😀`), URI (`&` query chars) and canonical
   tag edits on a sample bookmark.
2. **move** — moves a bookmark from Bookmarks Menu into Other Bookmarks.
3. **copy-with-rewritten-place-ref** — sets a child bookmark URI to
   `place:parent=<source-folder-guid>&queryType=1`, copies the folder into Other
   Bookmarks, and verifies the copy's URI references the new folder guid while
   the source reference is unchanged.
4. **sort-sections** — sorts a sample folder containing separator-delimited
   sections (folders first, then non-folders, stable collation) and verifies the
   resulting child order and fixed separator positions.
5. **repaired-document** — damages a sample document (missing guid/id, typeCode
   mismatch, invalid URI/tags, missing built-in root marker), repairs it with
   explicit repair offers plus a targeted URI edit, projects it, and saves it.
6. **linearized** — edits a sample bookmark (Unicode title, `&` URI query, tags)
   and saves with the Preferences **Linearized (single line)** format through
   `prepareSave(edited.state, "linearized")`; asserts compact single-line JSON
   with a trailing newline and no interior newline before restoring in Firefox.
7. **delete-with-dangling-place-ref** — edits a surviving bookmark outside a
   nested folder to `place:parent=<folder-guid>&queryType=1`, deletes that
   folder subtree through `deleteNodes`, and saves through `prepareSave`.
   Verifies deleted identities stay absent, expected counts match, and the
   external dangling URI remains byte-for-byte unchanged after Firefox re-export.
8. **insert-separator** — uses the deterministic `createRichPlacesDoc()` fixture
   and inserts below `bbbbbbbbbbbb` through `insertSeparatorBelow`. Verifies the
   inserted GUID, separator type, exact position, and surrounding order:
   `aaaaaaaaaaaa`, `ssssssssssss`, `bbbbbbbbbbbb`, new separator,
   `ffffffffffff`, `dddddddddddd`. Non-separator neighbors avoid relying on
   consecutive/trailing-separator normalization.
9. **create-empty-folder** — uses `createRichPlacesDoc()` and appends an empty
   folder inside `menu________` through the real `insertFolderInside`
   operation. Verifies the new EMPTY folder's GUID, title (`New folder`), type
   (`text/x-moz-place-container` / typeCode 2), parent (`menu________`), exact
   last-child order (`aaaaaaaaaaaa`, `ssssssssssss`, `bbbbbbbbbbbb`,
   `ffffffffffff`, `dddddddddddd`, new folder), and that it remains empty after
   Firefox import/export. This is the critical empty-folder compatibility gate;
   saved empty folders omit `children`.

Each output is restored into a **fresh disposable headless Firefox profile**
using Marionette chrome APIs (`MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1`):

```js
BookmarkJSONUtils.importFromFile(path, { replace: true })
BookmarkJSONUtils.exportToFile(exportedPath, { compress: false })
```

The script then verifies the Firefox-exported tree (node count, built-in roots,
edited values/tags, moved parent, copied folder/rewritten place URI, exact
sorted child order with separators fixed, repaired identity/type/root marker,
linearized saved content, deleted-subtree absence and unchanged dangling
`place:` URI, inserted separator GUID/type/position/neighbors, and created
empty-folder GUID/title/type/parent/exact order/emptiness) and also re-runs
FBM's load pipeline over the Firefox export.

### Current synthetic-fixture results (Firefox 162.0.2, 2026-12-29)

| Case | Input bytes | Firefox imported bookmarks | Nodes round-tripped | Result |
|---|---:|---:|---:|---|
| edit | 107,309 | 268 | 300 | PASS |
| move | 107,048 | 268 | 300 | PASS |
| copy-with-rewritten-place-ref | 108,003 | 269 | 302 | PASS |
| sort-sections | 107,283 | 268 | 300 | PASS |
| repaired-document | 107,339 | 268 | 300 | PASS |
| linearized | 67,376 | 268 | 300 | PASS |
| delete-with-dangling-place-ref | 106,517 | 267 | 298 | PASS |
| insert-separator | 4,529 | 7 | 15 | PASS |
| create-empty-folder | 4,539 | 7 | 15 | PASS |

All nine current cases passed. The first seven use `testdata/bookmarks-sample.json`;
the separator and empty-folder cases use the deterministic synthetic
`createRichPlacesDoc()` fixture. All fixtures are entirely synthetic, read-only
during the test, and require no personal bookmarks file.

### Open in Firefox compatibility spike (2026-12-29)

A separate local-only spike used Firefox 162.0.2, Marionette chrome inspection,
and an explicitly selected disposable profile:

- HTTP(S) startup opening passed with the exact local URI and expected title.
- Matching and missing `place:` queries both produced **Problem loading page**,
  even after the matching fixture was restored into that profile.
- Existing-instance headless handoff was inconclusive: the second headless
  process reported an existing but unresponsive Firefox, and no tab opened.

The maintainer therefore revised **Open in Firefox to HTTP(S)-only**. `place:`
is explicitly disabled in frontend and Go validators and never reaches the
launcher. This spike is not evidence for real-WebView or per-OS launcher
certification; those checks remain unchecked below.

### Original local-fixture results (historical)

These earlier results used a local 5,190-node backup and predate the synthetic
fixture and public-release cleanup.

| Case | Input bytes | Firefox imported bookmarks | Nodes round-tripped | Result |
|---|---:|---:|---:|---|
| edit | 2,427,767 | 4,712 | 5,190 | PASS |
| move | 2,427,670 | 4,712 | 5,190 | PASS |
| copy-with-rewritten-place-ref | 2,429,698 | 4,716 | 5,195 | PASS |
| sort-sections | 2,427,712 | 4,712 | 5,190 | PASS |
| repaired-document | 2,427,738 | 4,712 | 5,190 | PASS |
| linearized | 1,311,484 | 4,712 | 5,190 | PASS |

Notes:

- All FBM-saved inputs pass FBM validation with zero errors and are accepted by
  Firefox's real importer, including the linearized single-line output (about
  half the byte size of the indented outputs); the example fixture is never modified (SHA-256
  `ab3b48b5d483782256b9a8a8fd91324fb9cb9b849a5c7ddb10c8403292ebed19`).
- Known Firefox quirk observed: after `replace: true` restore in a fresh
  profile, Firefox's own `exportToFile` updates built-in root `dateAdded` to the
  restore time while keeping the historical `lastModified`, which triggers
  FBM's strict `timestamp-order` check if Firefox's re-export is loaded back
  into FBM. This does not affect FBM-saved inputs or Firefox restore; the
  acceptance script tolerates only that known exporter quirk when validating
  Firefox's export and still checks every semantic probe and other error class.

## 2. Packaging smoke (this Linux host)

### Linux packages (built and inspected)

```sh
wails3 task linux:create:deb
wails3 task linux:create:rpm
wails3 task linux:create:aur
```

| Artifact | Size | SHA-256 | Notes |
|---|---:|---|---|
| `bin/FBM.deb` | 4.4 MB | `3c1279c80d961cbf070b9c6c3b3715903053428ebe04e4c1ccd64f464d6fc2eb` | `FBM 0.1.0-1 amd64`, Depends `libgtk-4-1`, `libwebkitgtk-6.0-4`; contains `/usr/local/bin/FBM`, desktop entry, 16–512 px hicolor icons |
| `bin/FBM.rpm` | 4.5 MB | `c51063507117a72468796d3d42bca18b9ecb65376ac994393c9ee64ab164fe2c` | `FBM-0.1.0-1.x86_64`, vendor `FBM`, same payload |
| `bin/FBM.pkg.tar.zst` | 4.4 MB | `a65149806a3e285d5b0e8bf95461c51c594674dffffb47c254944c17ac6e65eb` | Arch Linux package payload with same files/icons |

Package metadata in `build/linux/nfpm/nfpm.yaml` now carries a concrete
maintainer and vendor instead of the template placeholders. Packages were
inspected with `ar`/`tar`, `rpm -qlp`/`rpm -qp`, and `tar --use-compress-program=zstd -tf`;
installation itself was not performed on this host (would modify system paths).

### AppImage (built after explicit approval)

```sh
wails3 task linux:create:appimage
```

Run after the user approved the one-time download. Wails v3.2.0 downloaded
`linuxdeploy-x86_64.AppImage` (19 MB) from the linuxdeploy continuous release
into `build/linux/appimage/build/`, used its embedded GTK plugin to bundle
GTK4/WebKitGTK 6.0 plus the host WebKit helpers, disabled stripping
(`NO_STRIP=1`, modern `.relr.dyn` system libraries), and packed the AppDir into
a type-2 AppImage (runtime commit `fedfad5`). No system packages were installed;
the linuxdeploy AppImage is executed with `--appimage-extract-and-run`.

| Artifact | Size | SHA-256 | Notes |
|---|---:|---|---|
| `bin/FBM-x86_64.AppImage` | 103 MB | `8176705afc5107090f7873be56e16fc2ac01cda359580a91341d2bb500c79d95` | ELF x86-64 type-2 AppImage; rebuilt on 2026-12-26 after the Preferences/Slate & Indigo theme UI refresh; staging AppDir 293 MB under the git-ignored `build/linux/appimage/build/`; `./bin/FBM-x86_64.AppImage --appimage-version` confirms the runtime starts. |

The AppImage was built on Fedora 45; portability still depends on bundled
libraries and the host glibc baseline. Full GUI launch is covered by the manual
checklist (§4). `build/linux/appimage/build/`, `build/linux/appimage/FBM` and
`build/linux/appimage/FBM.png` are staging outputs and are git-ignored.

### Cross-platform package build smoke

- **Windows binary**: `wails3 task windows:build` succeeded on Linux using the
  default CGO-free cross-compile, producing `bin/FBM.exe` (PE32+ x86_64,
  ~11 MB). The NSIS installer was **not** built because `makensis` is not
  installed; MSIX was not built because the MSIX/makeappx tooling is not
  installed (`wails3 task install:msix:tools` would fetch/install it). Both
  require the respective Windows build host or explicit tooling approval.
- **macOS app bundle (unsigned cross-build)**: `wails3 task darwin:package
  EXTRA_TAGS=purego` succeeded on Linux, producing `bin/FBM.app` containing a
  Mach-O x86_64 executable, `Info.plist`, `icons.icns` and `Assets.car`.
  Code signing was skipped automatically on Linux (`codesign` unavailable);
  running, ad-hoc/Developer ID signing, notarization and DMG creation require
  macOS (see below).

## 3. Signing and notarization

### Linux

- GPG signing is supported by the scaffold tasks:
  `wails3 setup signing` (stores password in keychain) then
  `wails3 task linux:sign:deb`, `linux:sign:rpm`, or `linux:sign:packages`.
  Optional vars `PGP_KEY` and `SIGN_ROLE` (origin/maint/archive/builder) can be
  supplied in `build/linux/Taskfile.yml`.
- Publish SHA-256 checksums alongside `.deb`/`.rpm`/`.pkg.tar.zst` (and any
  AppImage); repository metadata (APT/RPM/Arch) should be signed separately by
  the distribution channel.

### Windows

- Authenticode signing uses `wails3 setup signing` (certificate in keychain) or
  task vars `SIGN_CERTIFICATE` (PFX path) / `SIGN_THUMBPRINT` and
  `TIMESTAMP_SERVER` (default `http://timestamp.digicert.com`):
  - `wails3 task windows:sign` signs `bin/FBM.exe`.
  - `wails3 task windows:sign:installer` creates and signs the NSIS installer
    (requires `makensis` on Windows).
  - MSIX: `wails3 task windows:create:msix:package CERT_PATH=... PUBLISHER=...`
    (requires makeappx/msix tooling); sign the `.msix` with the same
    Authenticode certificate.
- Verify with `signtool verify /pa /v <artifact>` and test SmartScreen on a
  clean Windows 10/11 VM. WebView2 runtime is preinstalled on Windows 10/11;
  the NSIS task can generate the bootstrap installer for older systems.

### macOS

- Build, sign and notarize on macOS with Xcode command-line tools:
  1. `wails3 setup` — configure a Developer ID Application certificate/profile
     and a notarytool keychain profile.
  2. `wails3 task darwin:package` — build `.app` (universal via
     `wails3 task darwin:package:universal`).
  3. `wails3 task darwin:sign` — codesign with hardened runtime/entitlements.
  4. `wails3 task darwin:sign:notarize` — sign, submit with `notarytool`,
     wait, and staple the ticket.
  5. `wails3 task darwin:package:dmg` — optionally create the distributable DMG
     (sign/notarize the DMG as well).
- Verify with `codesign --verify --deep --strict --verbose=2 bin/FBM.app`,
  `spctl -a -vv bin/FBM.app`, and `xcrun stapler validate bin/FBM.app`.
- Ad-hoc signing (`codesign --force --deep --sign -`) is only for local
  development. Gatekeeper requires Developer ID signing + notarization on
  macOS 10.15+; minimum deployment target in this project is macOS 12.0.

## 4. Cross-OS manual smoke checklist

Run on real **Linux (GTK4 + WebKitGTK 6.0)**, **Windows 10/11 (WebView2)** and
**macOS 12+ (WKWebView)** — Playwright/browser tests are not a substitute.

### Native file/packaging behavior
- [ ] Install/run the platform package (`.deb`/`.rpm`/Arch/AppImage; Windows
      `.exe`/NSIS/MSIX; macOS `.app`/`.dmg`), verify icon/desktop entry and CLI
      argument opening (`FBM <backup.json>`).
- [ ] File → Open native dialog filters `*.json`; cancel leaves document intact.
- [ ] Open compressed `.jsonlz4` or `mozLz40` input shows the unsupported
      compressed-backup message and leaves the previous document intact.
- [ ] Open invalid object → repair mode; non-object/truncated/duplicate-key/unsafe
      integer input shows clear error and keeps previous document.
- [ ] Edit title/URI/tags, Save: chosen format UTF-8 (default 2-space indented;
      optional linearized single line with trailing newline via Preferences),
      original untouched until success, one timestamped `.backup-<UTC timestamp>`
      created next to first overwrite per target, second Save creates no extra
      backup.
- [ ] Save As to new path writes even when clean, updates title/file path and
      dirty marker, no backup for new target, resets backup flag for next Save.
- [ ] Save As to existing path prompts overwrite, creates backup, writes clean.
- [ ] External modification triggers Save conflict: Cancel keeps local dirty,
      Reload replaces with disk content, Overwrite creates backup and writes.
- [ ] Unsaved changes prompt (Save / Discard / Cancel) on Open, File → Quit and
      native window close; Save resumes the pending action.
- [ ] Title-bar `●` and status-bar `● Modified` track dirty/undo/saved revision.
- [ ] About dialog, menus, toolbar disabled states, status counts/messages,
      validation badge/panel, repair mode actions/undo/redo all work.
- [ ] File → Preferences… and `Ctrl/Cmd+,` open the modal Preferences dialog
      with stacked Appearance and File saving group boxes (no tabs); toolbar is
      unchanged; Esc/backdrop/Close/focus trap/focus restore work.
- [ ] Theme select (System / Light / Dark) applies live and persists: System
      follows the OS light/dark appearance (including live OS switches), while
      Light/Dark force the Slate & Indigo palettes; both palettes are app-owned
      (no OS accent import). Native window title-bar chrome still follows the OS
      when manually overridden.
- [ ] UI font-size presets Small 12 / Compact 13 / Default 14 / Large 16 /
      Extra large 18 px apply live to typography and tree virtualization row
      height (12/13/14/16/18 → 22/24/26/30/33 px), persist across restart, and
      look correct (no clipped text/dialogs/status) at 900×560 and 1200×760 in
      both light and dark palettes. Preferences load before the shell renders
      (no font-size flash).
- [ ] Save format Indented (default) and Linearized (single line) apply to the
      next Save/Save As only; changing it does not rewrite or mark the current
      document modified; clean same-path Save remains a no-op; Save As status is
      format-aware (`Saved 2-space indented copy to …` / `Saved linearized copy
      to …`); linearized output is single-line + trailing newline and restores
      in Firefox.
- [ ] Preferences persist atomically at the OS config path (Linux
      `${XDG_CONFIG_HOME:-~/.config}/FBM/preferences.json`, macOS
      `~/Library/Application Support/FBM/preferences.json`, Windows
      `%AppData%\FBM\preferences.json`; file mode 0600 where supported); missing
      file uses defaults silently, malformed/unreadable file falls back to
      defaults with the non-blocking warning `Preferences could not be read; using
      defaults.`, and an unwritable config path keeps the session value while
      showing inline + status errors that clear on the next successful save.

### Keyboard and editors
- [ ] Platform primary modifier (Ctrl vs Cmd) for Open/Save/Save As/Preferences/
      Cut/Copy/Paste/Undo/Redo/Select All; Ctrl+Y redo on Win/Linux.
- [ ] Ctrl/Cmd+X/C/V dimming, stale-cut clearing, paste cursor targeting,
      auto-expanded destination/selection and undo/redo restoration.
- [ ] F2/inspector editing, Enter/blur commit, Esc revert, inline errors block
      commit, tag chips/autocomplete/duplicates/delete-all, pending invalid blocks
      Save and focuses field.
- [ ] Alt+↑/↓ reorder; Shift+click/arrows selection; expansion keys/Tab panes.
- [ ] Folder context menu via right-click, Shift+F10 and Menu key; New folder
      inside listed before Sort by title, disabled reasons, default `New folder`
      title/duplicates, built-in-root destination, originating-pane focus/tree
      focus/inspector open, and folders-first per-section sort, separators fixed,
      undo/redo/status summary.
- [ ] Plain Delete removes selection/cursor targets and folder subtrees; macOS
      tree Backspace works, text inputs/modified shortcuts are safe, repeat is
      ignored, and undo/redo restores nodes and both panes' focus/expansion.
- [ ] Large-delete Cancel/Esc/backdrop/confirm, focus trap/restore, exact counts,
      D14/locked-root rejection, and non-blocking dangling `place:` warnings all
      behave correctly; Delete is suppressed during dragging.

### Context menu and Firefox launcher (Milestone 12)

- [ ] RMB, Shift+F10/Menu, multi-item arrow/Home/End navigation, accessible
      disabled reasons, originating-pane focus/active behavior, and resize /
      scroll / document-mutation invalidation in each real WebView.
- [ ] HTTP(S) opening with Firefox running and not running; status distinguishes
      launch request from completed navigation.
- [ ] Linux discovery, macOS bundle preflight/missing-app errors, and Windows
      HKCU/HKLM 32/64-bit registry discovery on their respective OSes.
- [ ] Exact-path, bare-PATH-name, empty, and invalid `FIREFOX_BIN` overrides;
      invalid overrides never fall back to another browser.
- [ ] `place:`, `javascript:`, `data:`, `file:`, and custom schemes are disabled
      without a launcher call; pending URI draft/error targeting is correct.
- [ ] Separator middle/end/consecutive insertion, lock rejection, dual-pane
      undo/redo, exact saved fields, and originating-pane selection/focus.
- [ ] New folder inside creates one empty last child with default title, no
      naming dialog or title focus, preserves duplicate titles, reconciles the
      other pane, restores exact identity/timestamps/view/dirty state across
      undo/redo, keeps clipboard entries valid, and saves an empty folder with
      `children` omitted and normalized indexes.

### Real-WebView pointer DnD (D12/§8)
- [ ] Pointer drag threshold/preview with count badge/move-copy mode; no native
      HTML5 ghost; invalid cursor on invalid targets/no indicator.
- [ ] Before/after sibling reorder and folder middle “into” append (collapsed
      folders valid); insertion line/into highlight.
- [ ] 500 ms hover-to-expand on collapsed folder; cancels on leave/Escape/drop.
- [ ] Auto-scroll near top/bottom pane edges mid-drag.
- [ ] Cross-pane move: destination becomes active, parent auto-expands, moved
      nodes selected, source pane reconciled; undo/redo restores both panes.
- [ ] Multi-drag topmost selection pruning, built-ins excluded, relative order.
- [ ] Copy modifier: Ctrl (Win/Linux), Option/⌥ (macOS); press/release mid-drag
      switches mode and drop copies; source unchanged.
- [ ] D14 rejection shows reason/status; Escape/blur/pointercancel cancels.
- [ ] Separators ordinary DnD nodes; drops may cross them.

### 20k-node / real data performance check
- [ ] `wails3 task bench:m3` baseline passes on the build host; note medians
      (expected virtualized ~74 DOM rows, ~100 ms render, ~+2.5 MB; see
      `docs/m3-benchmark.md`).
- [ ] Generate a temporary 20k-node backup using
      `frontend/src/schema/places/fixtures/benchmark.ts` (`build20kDoc`) and open
      it in the packaged app; expand all built-in folders in both panes; check
      load/expand responsiveness, scrolling, selection latency, memory stability,
      DnD near edges with virtualization, and undo history memory.
- [ ] Load a copy of `testdata/bookmarks-sample.json` (300 synthetic nodes) and
      spot-check counts, tags, `place:` queries, separators, and round-trip
      save/reopen determinism; optionally repeat with a local real backup.
- [ ] Real Firefox restore smoke (`make test-firefox`) passes on the
      release host with its installed Firefox; optionally import saved outputs
      via Firefox Library → Import and Backup → Restore → Choose File.
