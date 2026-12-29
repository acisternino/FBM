# Implementation change plan — Non-folder context-menu actions

Status: **implemented 2026-12-29 with HTTP(S)-only Open in Firefox scope (revised by maintainer after the `place:` spike failed). The separator-only D2 exception is approved and recorded. Native launcher, UI wiring, acceptance tests, and documentation are complete. `place:` is explicitly disabled and must not be launched.** This document records Milestone 12 scope; Milestone 13 later added the approved single-folder **New folder inside** command (see `docs/implementation-plan.md` §7.3 and `docs/milestones.md`).
Repository: this project checkout (Wails v3 + Go shell + React/TypeScript frontend).

## 1. Goal

Extend the existing in-app tree context menu with two commands on non-folder rows:

- **Open in Firefox** — launch the bookmark URI in Firefox without changing the document.
- **Add separator below** — insert one new, undoable Places separator immediately after the clicked row.

The existing **Sort by title** command remains available. Its command semantics stay intact except for the explicit, uniform originating-pane focus/active-pane policy in §4, which resolves a review finding in the current implementation.

## 2. Scope and decisions

### 2.1 Approved D2 exception

“Add separator below” creates a node, while settled decision D2 previously said creation was out of scope. The maintainer **approved the following exception on 2026-12-29**:

> General node creation remains out of scope; creation of a separator through “Add separator below” is approved.

This approval is recorded here and in `docs/implementation-plan.md`; no generic bookmark/folder creation is approved. The maintainer approved the revised plan and instructed implementation on 2026-12-29.

### 2.2 Confirmed choices from maintainer input

| Topic | Choice |
|---|---|
| Row coverage | Open the menu on **all non-folder rows**: bookmarks, separators, and opaque nodes. Show both new commands and disable them individually with an explanatory tooltip when unavailable. |
| Folder rows | Retain the existing folder context menu and “Sort by title”; do not add the two new commands to folders in this milestone. |
| URI schemes | Support **HTTP(S) only**. The maintainer revised this scope on 2026-12-29 after the real-Firefox `place:` spike failed. Disable `place:`, `javascript:`, `data:`, `file:`, and other custom schemes with a clear reason. |
| Adjacent separators | **Always insert exactly one separator** on every activation, including at the end of a folder, on an existing separator, or next to an existing separator. Consecutive separators are valid and undoable. |
| Firefox discovery | Auto-detect Firefox using per-OS mechanisms and honor **`FIREFOX_BIN`** as an executable override (exact path, or bare name resolved on `PATH`; see §5.2). Do not add a preference UI in this milestone. |
| Confirmation | No confirmation for either command. Opening is non-mutating; separator insertion is one small, easily undoable action. |
| Keyboard access | Support right-click, `Shift+F10`, and the Menu key through the existing context-menu command path. No additional global shortcuts for the two new actions. |

## 3. Exact command behavior

### 3.1 Target and availability matrix

| Target | Open in Firefox | Add separator below |
|---|---|---|
| Bookmark | Enabled when its committed URI is supported and valid | Enabled when the target is unlocked and its direct parent is an editable folder |
| Separator | Disabled: only bookmarks can be opened | Enabled under the same target/parent rules |
| Opaque node | Disabled: unknown data must not be reinterpreted as a bookmark | Enabled only when the target is unlocked and its direct parent is an editable folder |
| Folder | Existing folder menu and Sort command remain available | Not available in this milestone |

Additional target rules:

- Commands act on the **clicked row**, not on the current selection or the active pane’s selection. Merely opening the menu does not change selection, cursor, or active pane. Command/cancellation focus and active-pane behavior is defined uniformly in §4.
- Multi-selection never causes batch opening or multiple insertions.
- A read-only bookmark may still be opened because opening is non-mutating. Separator insertion is gated independently and remains disabled for locked targets/parents.
- Adding a separator beside an opaque node does not edit the opaque node; it changes only its editable parent’s child array. A locked opaque target or an opaque direct parent rejects insertion.
- Parent editability uses the existing `validateDestination`-style rules: reject the document root, extra/legacy root subtrees, and non-folder parents, while allowing built-in-root contents. Do **not** call `isLockedForMutation(parentId)` for this decision because it intentionally returns true for built-in roots. Check the target lock separately.
- Repair mode, no document, stale/missing targets, and targets no longer visible in the originating pane do not permit either action.
- Suppress the native WebView context menu only on tree rows. Native context menus inside text inputs remain available.

### 3.2 Open in Firefox

The store action must capture the originating `paneId`, target ID, display title, and **last committed** `raw.uri` when invoked:

1. Revalidate the current target, node kind, and URI availability at invocation time; do not trust only the menu’s rendered state.
2. Apply pending-editor gating only when the single-slot `pendingEditorDraft` or `pendingEditorError` matches **both** `nodeId === targetId` **and** `field === "uri"`. A title/tags draft or error, or a pending URI edit belonging to a different selected node, does not disable this target’s Open command. Apply the same predicate to rendered availability and invocation revalidation.
3. Preserve normal inspector blur/commit ordering. `TreeRow` focuses the tree before opening the menu, so a valid selected-node URI draft commits on blur first and Open uses that newly committed URI. An invalid matching URI draft/error remains disabled; FBM must never launch uncommitted text.
4. Close the menu immediately, activate the originating pane, and restore focus to its tree without changing selection or cursor (§4).
5. Call the platform launcher with the original URI string, unchanged and without URL normalization.
6. Do not save the file and do not change document contents, dirty state, history, selection, cursor, or clipboard. The only view changes are the explicit originating-pane activation/focus in §4.
7. Report **“Firefox launch requested”**, not “Page opened”; successful process creation does not prove that navigation succeeded.
8. Use a dedicated document/action generation counter, not only the existing file-open sequence. Increment/invalidate it on every document replacement (open, load, reload, repair transition/completion) and on every newer launch/action. A stale async result must not change current status. Test late results after open, reload, and repair paths.

### Shared Open-URI contract

The schema-layer frontend classifier and the Go defense-in-depth validator must implement the same rules and share the same test vectors:

- Schemes are case-insensitive. Only `http` and `https` are eligible.
- HTTP(S) must contain a literal `//` authority introducer. The authority component ends at the first `/`, `?`, or `#` and must contain a nonempty host after any optional userinfo/port; an empty or malformed authority is rejected. Forms such as `https:foo`, `https:/path`, and `https:///path` are not openable even though the editor’s broader URI regex may accept them for preservation/editing.
- Reject NUL, C0/C1 control characters, Unicode White_Space code points, and U+FEFF anywhere. Use an explicit shared code-point table and test vectors rather than assuming JavaScript and Go whitespace/regex defaults are identical. Do not rewrite or normalize an accepted URI during classification.
- Explicitly disable `place:` smart queries with the reason “Firefox place: smart queries are not supported by Open in Firefox.” Do not pass them to the launcher. The failed spike and scope decision are recorded in §8.
- Disable `javascript:`, `data:`, `file:`, and every other custom scheme with an explanatory tooltip/status.
- Preserve the accepted original URI byte-for-byte when passing it to the launcher, including `&`, `%`, and Unicode characters. Do not use a `net/url` or JavaScript `URL` round-trip that could normalize it.
- Disabled-item reasons must be exposed accessibly as described in §4, not solely through a disabled button’s native `title`.

**`place:` decision:** smart queries resolve against Firefox’s **current profile database**, not the JSON document open in FBM. More importantly, the real-Firefox spike produced “Problem loading page” for both matching and missing queries. The maintainer therefore revised Open in Firefox to **HTTP(S) only** on 2026-12-29. `place:` bookmarks remain editable/preserved in the document but are never launched by this command. Any future support requires a new proposal and successful compatibility evidence.

More generally, this command opens the URI in FBM’s document; it does not prove that the same bookmark or URI is installed in Firefox.

### 3.3 Add separator below

Add a strict, pure planning/operation path rather than enabling generic node creation:

1. Require an existing, visible non-folder target in the originating pane.
2. Resolve its direct parent and current sibling index; verify that the parent’s child array still contains the target at that position.
3. Require an editable folder parent using `validateDestination`-style checks, not `isLockedForMutation(parentId)`:
   - Contents of built-in roots are allowed.
   - Reject the document root, extra/legacy root subtrees, opaque parents, and stale relationships.
   - Check the target’s own lock separately.
4. Insert at `targetIndex + 1`. A last-child target therefore appends the separator.
5. Retain the existing maximum-depth guard defensively. Sibling insertion has the same depth as an already valid target, so a depth failure is not reachable from a valid document; any synthetic depth-failure test must be labelled as an invalid-state defense test.
6. Complete every validation before allocating identities or changing state. Catch thrown failures from **both** `env.newGuid` and `env.allocId` (including unavailable crypto, exhausted generation, and ID-space exhaustion). Any failure returns the original state with no document, view, history, dirty, or `nextId` mutation.

Every activation inserts exactly one separator, including when:

- The target is itself a separator.
- The next sibling is already a separator.
- The target is the final child.
- The same target is used repeatedly; each activation is a separate undoable command.

The new separator has the canonical Places shape and deterministic raw key order:

1. `guid` — fresh collision-checked 12-character GUID.
2. `title` — `""`.
3. `index` — correct initial position; the existing save candidate recomputes every index.
4. `dateAdded` — `now` in microseconds.
5. `lastModified` — the same `now` in microseconds.
6. `id` — fresh numeric ID from the monotonic high-water allocator.
7. `typeCode` — `3`.
8. `type` — `"text/x-moz-place-separator"`.

It has no `root`, `children`, `uri`, `tags`, `iconUri`, or inherited unknown fields.

Reuse or extract the fresh-GUID/high-water-ID allocation already used by copy/paste; do not create a second allocator and do not clone an existing separator, which could inherit unknown fields. The shared helper must catch both GUID and ID allocator exceptions. Refactoring copy allocation must preserve its current successful behavior and tests while adding the missing GUID-failure atomicity coverage.

Only the following change:

- The parent’s `children` array and `lastModified` (using the existing clamped `touchNodeRaw` behavior).
- The new separator node.
- The document’s monotonic `nextId` high-water mark.

Existing siblings keep their raw fields and timestamps. Indexes are normalized by the existing save pipeline. D14 is not triggered because insertion cannot empty a built-in root.

History/view behavior:

- Commit one history entry labelled **Add separator**.
- The originating pane is the destination: make it active, select the new separator, and make it cursor/anchor. Focus its tree and let the existing pane logic scroll the new row into view.
- Reconcile the other pane while preserving its existing GUID-based selection/cursor.
- Capture `viewBefore` before the command, including the previous `activePane` and affected panes’ selection/cursor. Capture `viewAfter` with the originating pane active and the new separator selected/cursor. Undo restores the previous supported view and saved-revision dirty state; redo restores the post-insert supported view.
- The existing `ViewFocus` contract stores selection, cursor, and active pane, but **not anchor or scroll position**. Do not promise literal anchor/scroll restoration and do not expand `ViewFocus` in this milestone. As today, `applyViewFocus` derives anchor from restored cursor and expands only required ancestors; the subsequent pane effect scrolls the restored cursor into view rather than restoring the old `scrollTop`. Unrelated expansion is not rewound.
- Redo restores the **same GUID, numeric ID, timestamps, and position**. `nextId` never decreases across undo/redo.
- Existing cut/copy clipboard state remains valid because no existing node moves or disappears.
- The new separator becomes a boundary for subsequent folder sorting. Consecutive separators produce valid empty sections.
- Set the exact success status to `Added separator below "<label>" — Ctrl+Z to undo` on Windows/Linux and `Added separator below "<label>" — Cmd+Z to undo` on macOS. Use `Separator` for a separator target; otherwise use `getDisplayName(target) || "(untitled)"`.

## 4. Context-menu UI and command integration

Generalize `frontend/src/ui/ContextMenu.tsx` from one hard-coded item to a descriptor list:

- Render enabled/disabled items and their reasons. Give each disabled item an accessible description via `aria-describedby` and a hover/focus-visible wrapper or equivalent; do not rely solely on a disabled button’s native `title`, whose behavior differs across WebViews.
- Focus the first enabled item, or the menu container if every item is disabled.
- Implement Arrow Up/Down and Home/End navigation across items, skipping disabled items.
- Preserve Enter/Space activation, Esc/Tab close, and outside-pointer close.
- Measure the larger menu for viewport clamping.
- Capture and use `contextMenu.paneId` and `contextMenu.targetId`; never substitute the current active pane or selection.

### Uniform originating-pane focus/active contract

This explicit policy resolves the current mismatch between `ContextMenu.tsx`, which focuses `view.activePane`, and `TreeRow.tsx`, which can open a menu in an inactive pane:

- **Opening only:** preserve selection, cursor, and active pane as today.
- **Cancel/Esc/Tab/outside close:** activate `contextMenu.paneId` and focus its tree, without changing selection or cursor.
- **Open in Firefox:** activate `contextMenu.paneId` and focus its tree, without changing selection, cursor, document, or history.
- **Add separator below:** the originating pane is the destination and becomes active; select/cursor the new separator and focus its tree.
- **Sort by title:** apply the same originating-pane activation/focus rule. Selection and cursor remain attached to their existing GUIDs. Capture `viewBefore`/`viewAfter` including `activePane`, so undo restores the previous active pane and redo restores the originating pane.
- Every menu exit restores focus to `contextMenu.paneId`, never to an unrelated `view.activePane`.

The Sort active-pane rule is an **intentional consistency change** from the current implementation, which preserves the previously active pane after sorting from an inactive-pane menu. Update those active-pane test expectations and record the policy in the authoritative specification; all unrelated sorting behavior remains a regression boundary.

### Menu invalidation

Close and invalidate the menu on:

- Every document replacement: open/load, save-conflict reload, repair transition, or repair completion.
- Any document/history mutation, including undo/redo, or any change that can alter the target’s kind, parent, or visibility.
- External selection/cursor/active-pane changes, pane scrolling/collapse, target-row virtualization/loss, and window resize.
- Pending editor draft/error changes do **not** close the menu solely for that reason; descriptors recompute disabled states in place, which also handles an invalid blur that publishes its error just after opening.

Do not leave a fixed-position menu attached to a stale row. Revalidate target and availability again at invocation as defense in depth. Launcher async results use the dedicated generation counter in §3.2, independently of menu closure.

Update:

- `frontend/src/ui/TreeRow.tsx` to open the menu for non-folder rows while retaining folder behavior.
- `frontend/src/model/store.ts` to broaden visible-target menu opening, add target-specific Open/Add actions, and implement the generation/invalidation rules.
- `frontend/src/model/commands.ts` so `contextMenu.open` works for folder and non-folder cursor rows.
- `frontend/src/ui/shell.css` only as needed for multiple items, accessible disabled explanations, and the wider labels.

## 5. Firefox native launcher and platform seam

### 5.1 Why a new launcher is required

Wails’ built-in `Browser.OpenURL` opens the **default browser**, which does not satisfy “Open in Firefox.” Add a small Firefox-specific native service, proposed as `internal/firefox/`, and register it in `main.go` as `FirefoxService`. Regenerate Wails bindings through the normal build process rather than hand-editing generated files.

The service receives only a URI string. Go must not decode, re-encode, or otherwise inspect the bookmark document.

### 5.2 Launch safety and process behavior

- Implement the exact shared Open-URI contract in §3.2 again in Go as defense in depth, with identical test vectors in both layers. Classify without a normalizing `net/url` round-trip and pass the accepted original string unchanged.
- Use direct argument arrays with `os/exec`; **never invoke a shell**.
- Treat `FIREFOX_BIN` solely as an executable override, never as a command line containing extra arguments. If it is absolute or contains a path separator, use that exact path. If it is a bare executable name, resolve it with `exec.LookPath` on `PATH`. An invalid override returns an error and never falls back to another browser.
- Complete discovery/preflight synchronously enough to return missing-application and executable-validation errors before reporting “launch requested.”
- Only after preflight, start the browser asynchronously and reap the child with `go cmd.Wait()`, following Wails’ own browser-launcher pattern.
- Return discovery/preflight/start errors to the frontend. Late remote-handoff/navigation failures may still be visible only in Firefox; do not claim otherwise.

### 5.3 Discovery order

1. `FIREFOX_BIN`, using the exact-path-versus-bare-`PATH`-name rules in §5.2.
2. Platform defaults:
   - **Linux:** `firefox`/`firefox-esr` on `PATH` and standard native-install locations.
   - **macOS:** locate Firefox through Launch Services/metadata (for example `mdfind` for bundle identifier `org.mozilla.firefox`) and standard system/user Applications locations. Verify the discovered bundle’s `Contents/MacOS/firefox` executable and launch that executable directly with the spike-verified arguments. Do not use an un-preflighted `open -a Firefox` and then report success merely because `open` started. If an `open` helper is retained, wait with a timeout for that short-lived helper to exit and inspect its status before reporting launch requested.
   - **Windows:** Mozilla Firefox registry `PathToExe` values under both HKCU and HKLM and both applicable 32/64-bit registry views, plus standard Program Files/local-install locations.
3. Return an actionable “Firefox could not be found; set FIREFOX_BIN” error.

Production launching uses Firefox’s normal/default profile and existing-instance handoff. Flatpak, Snap, portable installations, nonstandard profiles, and custom install locations may require `FIREFOX_BIN`; document initial limitations instead of implying universal discovery. Do not install Firefox or other system tooling without maintainer approval.

### 5.4 Frontend platform seam

Extend the existing provider seam with `openInFirefox(uri: string): Promise<void>`:

- `frontend/src/platform/wails.ts`: call `FirefoxService`.
- `frontend/src/platform/index.ts`: preserve lazy Wails provider loading.
- `frontend/src/platform/fake.ts`: record requested URIs and support injected failure for Vitest/Playwright.
- `frontend/src/platform/fileProvider.ts`: add the method and any small result types needed.

Although the interface is named `FileProvider`, it already transports preferences; extending it avoids a second provider bootstrap and keeps all native calls behind the existing fake/Wails boundary.

## 6. Proposed code layout

- `frontend/src/model/separator.ts` — pure target validation/planning and `canAddSeparatorBelow` presentation helper.
- `frontend/src/model/operations.ts` — `insertSeparatorBelow`, using shared identity allocation and returning `insertedIds`/`destinationParentId`.
- `frontend/src/schema/places/separator.ts` — canonical separator raw factory; export through `schema/places/adapter.ts` so Places field knowledge stays at the schema boundary.
- `frontend/src/schema/places/fields.ts` or a focused adjacent module — supported-Open-URI classification and reasons, exported through the adapter.
- `internal/firefox/` — native service, per-OS discovery/launch files, and tests.
- Existing store/command/UI/platform files listed above.

No serializer change should be necessary: `buildNormalizedCandidate`/`prepareSave` already recompute indexes, validate the candidate, serialize, and pre-scan output.

## 7. Corner-case checklist

Implementation and review must explicitly cover:

- Right-click in an inactive pane or outside a multi-selection, including originating-pane activation/focus and `activePane` restoration across undo/redo.
- Last-child insertion, existing-separator targets, and repeated/consecutive insertion.
- Built-in root contents allowed; document/extra roots rejected; target lock checked separately from `validateDestination`-style parent editability.
- Opaque targets, locked opaque targets, and children whose direct parent is opaque.
- GUID **and** ID thrown allocation failures with atomic rejection. Maximum-depth coverage is defensive only and must use a clearly labelled invalid synthetic state.
- The complete shared URI contract in both languages: case-insensitive HTTP(S) schemes, literal `//` plus host, controls/NUL/whitespace, explicit `place:` rejection, and unchanged `%`/Unicode/shell-metacharacter arguments.
- Firefox missing during preflight, invalid exact-path and bare-name overrides, and already running versus not running. `place:` must remain disabled rather than reaching these launcher paths.
- Valid URI draft auto-commit on tree-focus blur, invalid matching URI draft/error, non-URI drafts/errors, target-different-from-selection, and asynchronous launcher completion after open/reload/repair/document replacement.
- Menu scrolling/virtualization, every document/history invalidation path, stale targets, accessible disabled reasons, disabled-item keyboard navigation, and viewport edges.
- Dual-pane selection/cursor/active-pane restoration, exact identity/timestamp restoration, dirty tracking, and high-water IDs. Anchor and scroll are explicitly **not** restored by the existing `ViewFocus` contract.
- Open never marking the document dirty or creating history.
- Existing folder sorting except for the intentional uniform originating-pane active/focus policy, and native text-input context menus remaining unaffected.

## 8. Firefox compatibility spike and scope decision

The required spike used the following procedure on Linux; equivalent per-OS checks remain manual release work:

1. Launch an HTTP(S) URL with Firefox already running and with Firefox not running.
2. Verify exact new-tab arguments for direct Linux/Windows executables and the discovered macOS bundle executable, plus missing-application preflight errors.
3. Restore a synthetic fixture into a **disposable profile**, stop the acceptance instance, then relaunch Firefox explicitly with that profile (for example `--profile <disposable-dir> --no-remote`, using the platform-equivalent verified arguments) before opening a matching `place:` query. Do not accidentally test against the default profile.
4. In that same explicitly selected disposable profile, open a `place:` query whose GUID is absent and record the actual behavior.
5. Verify auto-discovery, exact-path and bare-name `FIREFOX_BIN` overrides, invalid overrides, and macOS missing-application preflight. Cover both Windows registry views where applicable.
6. Record how the tested Firefox version handles consecutive and trailing separators so acceptance expectations do not assume normalization behavior that was not observed.

### Spike result on 2026-12-29 — compatibility gate failed

A local-only real-Firefox spike used Firefox **162.0.2**, a disposable profile, and Marionette chrome inspection. The fixture import succeeded (6 bookmarks). Results:

- HTTP(S) startup opening passed with the exact local URI, including `&` query content and the expected page title.
- `place:parent=menu________&queryType=1` opened a tab with the expected `place:` URI but title **“Problem loading page”**, even though `menu________` and the query bookmark had just been restored into that explicitly selected profile.
- A missing-GUID `place:` query also produced **“Problem loading page”**.
- The existing-instance headless handoff check was inconclusive/failed: the second headless process reported that Firefox was already running but not responding, and the original instance remained on `about:blank` for both HTTP and `place:` attempts.

Therefore `place:` must not be represented as working command-line support. HTTP(S) startup behavior is proven only for the tested headless Linux case; real-WebView and per-OS checks remain outstanding. The temporary spike script and profiles were outside the repository, and its Firefox processes/local server were shut down.

**Maintainer decision on 2026-12-29:** revise Open in Firefox to **HTTP(S) only**. `place:` is explicitly disabled in the frontend classifier and must also be rejected by the Go validator. Do not convert smart queries, substitute the default browser, or claim that they work. Any future `place:` support requires a new proposal and successful compatibility evidence.

## 9. Tests and verification

### 9.1 Vitest and React Testing Library

- Separator canonical raw key order/shape, exact status text, insertion positions, consecutive/end cases, built-in-root contents allowed, extra-root/opaque-parent/locked-target rejection, timestamps, and exact field preservation.
- Atomic thrown failures from **both** GUID and ID allocators. Label any maximum-depth test as an invalid-synthetic-state defense case because valid sibling insertion cannot newly exceed depth.
- `prepareSave` index normalization and zero-error validation after insertion.
- One history entry, exact undo/redo identities/timestamps/order, saved-revision dirty transitions, nondecreasing `nextId`, and previous/post-command `activePane`. Test the actual supported `ViewFocus` contract: selection/cursor/active pane and narrow expansion are restored; anchor/scroll are not promised.
- Originating/other pane selection, cursor, expansion, focus, and scroll-into-view behavior, including right-click in an inactive pane and the intentional Sort active-pane policy.
- Shared URI-classification vectors, valid URI auto-commit on blur, invalid matching URI draft/error, non-URI drafts/errors, target-different-from-selection, dedicated generation invalidation after open/reload/repair, and fake-launcher success/failure.
- Every row kind, accessible disabled reasons, RMB/keyboard opening, multi-item focus navigation, outside/Esc close, every menu-invalidation path, viewport positioning, and originating-pane focus restoration.
- **Intentionally update** the former folder-only expectations in `frontend/src/model/commands.test.ts`, `frontend/src/model/store.test.ts`, `frontend/src/ui/AppShell.test.tsx`, and `frontend/e2e/sorting.spec.ts`. Update Sort active-pane expectations for §4. Keep all unrelated sorting assertions unchanged and green.

### 9.2 Go tests

- The same URI contract vectors as the frontend: case-insensitive HTTP(S) schemes, literal `//` plus host, controls/NUL/whitespace, explicit `place:` and other rejected schemes, and unchanged original argument passing.
- Direct no-shell command construction, including URLs containing shell metacharacters, `%`, and Unicode.
- Exact-path versus bare-name `FIREFOX_BIN` resolution, discovery order, missing executable/preflight failure, invalid override without fallback, and process-start errors using injected fakes.
- macOS discovery/preflight failure must be returned before “launch requested”; do not test only `cmd.Start()` for an `open` helper. Cover Windows registry-view selection with injectable abstractions where possible.
- Per-OS files receive compile checks where possible; actual discovery/launch still requires per-OS manual verification.

### 9.3 Playwright

Add a focused context-menu spec or extend the existing sorting spec:

- RMB and keyboard flows for bookmark, separator, and opaque rows.
- Exact fake-launcher URI and proof that Open creates no history/dirty change.
- Separator insertion, consecutive/end cases, lock rejection, undo/redo, dual-pane behavior, exact status, and saved payload checks.
- Originating-pane activation/focus for Open/Add/Sort/cancel and previous/post-command `activePane` across undo/redo.
- Accessible disabled-item reasons, disabled-item keyboard navigation, menu invalidation, and native text-input behavior.

### 9.4 Firefox restore acceptance

Add an **eighth** case to `frontend/scripts/m9-firefox-acceptance.mjs`, loading the real TypeScript operation through the script’s existing Vite SSR pattern:

- Start from `createRichPlacesDoc()` and target bookmark `bbbbbbbbbbbb` in `menu________`. Insert through the real `insertSeparatorBelow` operation and capture the returned new GUID.
- The resulting menu order must be `aaaaaaaaaaaa`, `ssssssssssss`, `bbbbbbbbbbbb`, **new separator**, `ffffffffffff`, `dddddddddddd`. The new separator therefore has non-separator neighbors; this case deliberately does not depend on Firefox normalization of consecutive or trailing separators. Consecutive/end behavior remains covered by FBM model/Playwright tests, with any additional Firefox normalization expectations based on §8’s observed spike.
- Save through `prepareSave`, restore into a fresh disposable Firefox profile, export again, and verify the inserted GUID, separator type, exact position, and surrounding node order. If the spike shows that Firefox does not preserve separator GUIDs, stop and obtain a maintainer decision rather than weakening the assertion silently.
- Update the case count/results documentation from seven to eight only after an actual eight-case run.

This restore case proves separator import compatibility; it does **not** prove the Open in Firefox launcher.

### 9.5 Required commands and manual checks

After adding `FirefoxService`, regenerate the tracked Wails bindings through the normal build task and review/commit them before expecting typecheck to pass on a clean checkout. Then run before reporting implementation complete:

```sh
make typecheck
make test
make test-e2e
make test-firefox
make build
```

`make test-firefox` currently exits successfully with `SKIP` when `/usr/bin/firefox` is absent and no override is supplied. **A skip is not a pass**: final verification must explicitly distinguish “8/8 passed” from “not run/skipped” and identify the Firefox binary/profile used.

Real-WebView/per-OS checks remain explicit: HTTP(S) opening with Firefox running/not running, auto-discovery/preflight, exact-path/bare-name/invalid `FIREFOX_BIN`, missing-Firefox errors, verification that `place:` is disabled without a launcher call, and originating-pane context-menu keyboard/focus behavior. State clearly which platforms were and were not tested.

## 10. Documentation updates after implementation

- `docs/implementation-plan.md`: record the approved D2 exception; update scope, operations, context-menu/keyboard sections, architecture/layout, testing, milestones, decisions, and risks.
- `README.md`: document both commands, HTTP(S)-only opening, explicit `place:` rejection and spike evidence, undo behavior, and Firefox discovery/override.
- `AGENTS.md`: update current status and guardrails only after implementation; change Firefox acceptance from seven to eight cases.
- `docs/milestones.md`: append the milestone and actual verification results.
- `docs/m9-acceptance.md`: add the eighth restore case and manual Open in Firefox checklist.
- This file: mark implementation/verification complete only after all required checks pass.

## 11. Suggested implementation order / Conventional Commits

The maintainer approved the plan on 2026-12-29 and subsequently narrowed Open to HTTP(S) only after the spike. Implement in this order:

1. `docs: approve separator-only creation exception` — completed; records D2 and the uniform originating-pane policy.
2. `feat: add separator and open-uri model` — completed; schema factory, pure planning/operation, shared identity allocation, URI classifier, and unit tests.
3. `fix: restrict Firefox opening to HTTP(S)` — record the spike/scope decision and explicitly reject `place:` in both validators.
4. `feat: add native Firefox launcher` — Go service, per-OS discovery/preflight, provider/fake wiring, regenerated tracked bindings, Go tests.
5. `feat: extend tree context menu actions` — store/commands/UI/CSS, generation invalidation, uniform pane/focus policy, and component/store tests.
6. `test: cover context menu and separator Firefox acceptance` — Playwright and eighth Firefox restore case.
7. `docs: document context menu actions` — final documentation and actual verification record, explicitly distinguishing Firefox passes from skips.

Stop at the milestone boundary for maintainer review. No system dependency installation is expected; follow the tooling approval rule if anything is missing.

## 12. Acceptance criteria

- [x] The separator-only D2 exception is explicitly approved and recorded in §2.1.
- [x] The approval is recorded in `docs/implementation-plan.md`.
- [x] No generic creation UI is introduced.
- [x] All non-folder rows expose both commands with correct per-command disabled states and accessible reasons; folder Sort remains available with only the explicit §4 active/focus policy change.
- [x] Opening/cancelling/Open/Add/Sort all follow the uniform originating-pane focus/active contract; `viewBefore`/`viewAfter` restore the supported active-pane/selection/cursor state correctly.
- [x] Open uses the clicked bookmark’s committed supported URI, applies target+URI-specific draft gating after blur/commit ordering, launches Firefox without shell invocation, and never mutates document contents/history/dirty state.
- [x] Frontend and Go pass identical URI-contract vectors and preserve accepted original URI bytes.
- [x] HTTP(S) behavior is proven in real Firefox with the intended profile; `place:` is explicitly disabled in both validators, never reaches the launcher, and the failed spike/scope decision remains documented.
- [x] Firefox auto-discovery/preflight and exact-path/bare-name/invalid `FIREFOX_BIN` failures are clear, including macOS missing-application detection; live-profile smart-query limitations are documented.
- [x] Every Add activation inserts exactly one canonical separator, in deterministic raw key order, immediately below the target, including end/consecutive cases, with the specified status message.
- [x] Lock, parent, visibility, and thrown GUID/ID allocation failures are atomic; any depth test is labelled as invalid-state defense coverage.
- [x] Insert is one undoable command; undo/redo restores exact identities/timestamps/order and the supported selection/cursor/active-pane/dirty state, never lowers `nextId`, and does not claim unsupported anchor/scroll restoration.
- [x] Former folder-only test expectations are intentionally updated; unrelated sorting regressions remain green.
- [x] Unit/component/Go/Playwright tests and an actual eighth Firefox restore case pass; typecheck and build pass with regenerated tracked bindings.
- [x] Real-WebView/per-OS launcher checks are reported separately, including anything not run; a Firefox `SKIP` is never reported as a pass.

## 13. Verification record (2026-12-29)

- `make check` passed: version synchronization, frontend typecheck, all Go tests,
  **387 Vitest tests**, and **35 Chromium Playwright tests**.
- `make build` passed and produced the Linux Wails binary with regenerated
  tracked bindings.
- `make test-firefox` passed **8/8 actual cases** with Firefox 162.0.2. The new
  `insert-separator` case used 4,529 input bytes, imported 7 bookmarks, and
  round-tripped 15 nodes with the inserted GUID, type, position, and neighbors
  preserved. No case skipped.
- macOS and Windows `internal/firefox` test packages compiled successfully with
  `GOOS=darwin` and `GOOS=windows`; their runtime discovery was not executed.
- The separate real-Firefox spike passed local HTTP(S) startup opening but failed
  matching and missing `place:` queries with “Problem loading page”; existing
  instance headless handoff was inconclusive. The maintainer selected HTTP(S)-only.
- **Not run:** real-WebView interaction, native Wails launcher integration,
  existing-instance GUI handoff, macOS/Windows runtime discovery, other-OS
  packaging/install, signing, and notarization. These remain manual release tasks
  in `docs/m9-acceptance.md`.
