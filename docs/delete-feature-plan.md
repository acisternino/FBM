# Implementation change plan — Delete key / delete operation

Status: **implemented 2026-12-27 — D2 revision approved by the maintainer for delete only**. Node creation remains out of scope.
Repository: this project checkout (Wails v3 + Go shell + React/TypeScript frontend).

## 1. Goal

Add an undoable **Delete** operation triggered by the `Delete` key:

- Works on a **plain item** (bookmark, separator, opaque node).
- Works on the **current selection** (multi-selection; topmost payload; selected descendants pruned).
- Works on an **entire folder** (folder + complete subtree).
- Confirmation dialog **only for large deletes**.
- When there is **no selection**, Delete falls back to deleting the **cursor row**.
- On macOS, a tree-focused `Backspace` also triggers Delete (in addition to `Delete`).
- Dangling `place:` references are left untouched and documented, with a non-blocking warning.

The maintainer explicitly approved reopening settled decision **D2** for delete only. The authoritative specification, README, and project guidance have been updated as specified in §8.

## 2. Settled decisions for this change

| Topic | Decision |
|---|---|
| Confirmation | Only for **large deletes**. Threshold: **10 or more distinct nodes removed in total, including folder descendants**. Export `DELETE_CONFIRM_THRESHOLD = 10` from `frontend/src/model/delete.ts`. Below threshold → immediate deletion; at or above threshold → confirmation required. |
| Target rule | If the active pane's raw selection is non-empty, resolve its operable payload with `payloadSelection`: locked nodes are intentionally excluded and ancestor/descendant duplicates are pruned. If the raw selection is empty, delete the cursor row only when it exists and is deletable. A non-empty selection that yields no operable payload disables the command and **never** falls back to the cursor, including when all selected IDs are stale or locked. |
| Strict planning vs UI filtering | `resolveDeleteTargets` performs the UI's intentional locked-node filtering for mixed selections. `planDelete` is strict about the IDs it receives: empty input, any missing ID, or any locked ID rejects the whole plan. Thus a direct `planDelete(doc, [lockedId, normalId])` fails atomically, while the UI can still delete the normal subset of a mixed selection. |
| Folders | Deleting a folder removes the folder and every descendant recursively. Each surviving parent of a top-level deleted ID loses those direct children and has `lastModified` bumped. |
| Atomicity | Validate the entire plan before mutating. Any planning, target, lock, or D14 error means no document/view mutation, no history entry, and no partial effects. An error status is allowed. |
| Confirmation dialog | For removals ≥ threshold: modal `DeleteConfirmDialog` showing top-level and total-node counts, kind breakdown, and any `place:` reference warning. Default focus **Cancel**; destructive **Delete** button; Esc/backdrop cancel; focus trap/restore. Cancel changes no document, view, history, or dirty state. |
| Small deletes | Immediate and undoable via one history entry; status message includes the exact removed-node count and Undo hint. |
| Count meanings | `topIds.length` is the number of top-level payload items. `removedCount`/`removedIds.length` is the number of distinct removed nodes, including all descendants. `counts` breaks down `removedCount` by kind and therefore sums to `removedCount`. `placeReferenceCount` is the number of unique surviving bookmark nodes with a matching reference, not the number of matching URI parameters. The confirmation threshold uses `removedCount`. |
| macOS key | `Delete` everywhere; additionally unmodified `Backspace` when the delete command's tree focus gate passes on macOS. `Backspace` is not mapped to delete on Windows/Linux. |
| Key repeat | Ignore repeated delete keydown events (`event.repeat`) in `AppShell` so holding the key cannot delete multiple items or open multiple dialogs. Text-input repeat behavior remains native. |
| Focus scope | Delete dispatches only through the existing tree-command focus gate (`[data-pane-tree]`, body/document element, or null target). It is ignored inside text/tag inputs, selects, menus, dialogs, context menu, inspector, toolbar, and splitter/resizer. Text-input `Delete`/`Backspace` continues editing text normally. |
| Locks | Built-in roots (`menu________`, `toolbar_____`, `unfiled_____`, `mobile______`), document root, and preserved legacy/extra root-level subtrees are non-deletable (`isLockedForMutation`). Mixed UI selections skip locked nodes during target resolution; locked-only selections are disabled. |
| D14 | A deletion that would empty a built-in root is rejected atomically with `Cannot empty the built-in root "<label>".`, where `<label>` is exactly `getDisplayName(rootNode) || builtin.label`, matching `moveNodes`. Multi-selection where another built-in would become empty blocks the whole delete. Deleting a non-last child of a built-in root is allowed. |
| Repair mode | Delete is disabled in repair mode, with no document open, or with error-severity document validation issues. Pending editor drafts/errors do not otherwise block deletion; state belonging to removed nodes is cleaned up. |
| Dangling references | Never rewrite or remove surviving `place:` queries or unknown-field references. Detect matching `parent=<guid>` parameters only in surviving bookmark `uri` strings, using the schema-layer parser described in §3. Show a non-blocking warning in the confirmation dialog when present and in the post-delete status for both small and large deletes. Unknown-field references are untouched and documented as a limitation. |
| Undo/redo | One undoable `Delete` history command per confirmed user action. Undo restores every removed node with exact `guid`/`id`/raw fields/children order/timestamps; redo deletes again. `nextId` never decreases. Saved-revision dirty tracking follows existing rules. View restoration follows the narrow expansion rules in §4; expanded sets are never rewound wholesale. |
| Scope exclusions | No node creation; no context-menu Delete item (shortcut-only); no trash/recycle-bin; no deletion while dragging; no deletion of locked/extra root data; no Go changes. |

## 3. Model and schema layers

### 3.1 Delete planning and operation

Create `frontend/src/model/delete.ts` for pure target/planning helpers (no React/DOM):

- `DELETE_CONFIRM_THRESHOLD = 10`.
- `DeleteCounts`, `DeletePlan`, and `DeletePlanResult` types. A successful `DeletePlan` contains:
  - `topIds: NodeId[]` in tree order;
  - `removedIds: NodeId[]` in deduplicated subtree pre-order;
  - `removedCount: number`;
  - `counts: { folders; bookmarks; separators; opaque }`;
  - `placeReferenceIds: NodeId[]` in document pre-order, deduplicated;
  - `placeReferenceCount: number` (`placeReferenceIds.length`).
- `resolveDeleteTargets(doc, pane): NodeId[]`:
  - If `pane.selection.length > 0`, filter to existing IDs and return `payloadSelection(doc, existingSelection)`; never use the cursor, even if the result is empty.
  - Otherwise return `[pane.cursorId]` only when it exists and `!isLockedForMutation(doc, cursorId)`; else return `[]`.
- `planDelete(doc, ids): DeletePlanResult`:
  1. Reject empty input, any missing ID, or any ID for which `isLockedForMutation` is true. Do this **before** calling `payloadSelection`, so direct callers cannot silently bypass a rejected target.
  2. Call `payloadSelection(doc, ids)` only to prune ancestor/descendant duplicates and establish `topIds`.
  3. Collect every subtree ID with `getSubtreeIds(doc, id)` in pre-order, deduplicate, and compute `removedCount` and the kind breakdown.
  4. Apply D14 before mutation: for each `BUILTIN_FOLDER_ROOTS` entry present, if any direct child is in `topIds` and removing the top-level payload would leave zero direct children, return exactly `Cannot empty the built-in root "${getDisplayName(rootNode) || builtin.label}".`
  5. Compute surviving place references without mutating the document, as specified in §3.2.

Add `deleteNodes(state, ids, env): OperationResult` to `frontend/src/model/operations.ts`, using `planDelete`:

- On failure return the original state object with `{ ok: false, changed: false, error }`.
- On success build a new `nodes` map without every removed ID. For each surviving parent of a top-level ID, filter those IDs from `parent.children` and set `raw = touchNodeRaw(parent.raw, now)`; `touchNodeRaw` preserves the `lastModified >= dateAdded` invariant.
- Do not bump deleted nodes' timestamps. Preserve all surviving raw/unknown fields and `nextId` exactly. Return `removedIds` (extend `OperationResult` in `frontend/src/model/types.ts` with optional `removedIds?: NodeId[]`).
- Deleting all children of a normal folder leaves an empty folder (`children: []` in memory); save candidate generation omits `children`. Normal folders have no D14 guard. Opaque nodes are deletable as whole subtrees; locked extra-root nodes are rejected by strict plan validation.
- No serializer changes are required: `buildNormalizedCandidate`/`prepareSave` already normalize every `index`, omit empty `children`, validate the candidate, and pre-scan serialized output.

### 3.2 Schema-owned `place:` reference detection

Extend `frontend/src/schema/places/references.ts` and re-export the new helper through `frontend/src/schema/places/adapter.ts`:

- Add `findPlaceReferenceIds(uri: string, removedGuids: ReadonlySet<string>): string[]` returning the matching removed GUIDs.
- Factor the existing `rewritePlaceUri` query-token handling into a shared internal parser/visitor used by both rewriting and detection. Do not implement a separate substring scanner in `model/delete.ts`.
- Detection must exactly match copy rewriting: case-insensitive `^place:`; optional `?`; split query parameters on `&`; split each parameter at its first `=`; exact case-sensitive key `parent`; exact, undecoded GUID value match. No URI normalization or mutation.
- `planDelete` scans only surviving nodes with `kind === "bookmark"` and string `raw.uri`. A bookmark with multiple matching parameters appears only once in `placeReferenceIds`. References inside removed subtrees and unknown fields are not counted.

## 4. Store, command, history, and dialog integration

### 4.1 Keymap and commands

- `frontend/src/keys/keymap.ts`:
  - Add `CommandId "node.delete"` and `SHORTCUT_SPECS` metadata for plain `Delete` labels/docs.
  - Resolve only unmodified `Delete`; on macOS also resolve unmodified tree-command `Backspace`. Reject Shift/primary/alt combinations. Preserve the existing text-input early return (only Enter/Esc).
- `frontend/src/model/commands.ts`:
  - Add `COMMAND_LABELS["node.delete"] = "Delete"`.
  - `isCommandEnabled("node.delete", state)` requires an editable document, no repair mode/error-severity issues, and `resolveDeleteTargets(doc, activePane).length > 0`.
  - `dispatchCommand` calls `state.deleteSelection()`.
- `frontend/src/ui/AppShell.tsx`:
  - Include `node.delete` in tree-command focus gating.
  - After key resolution and before dispatch, prevent and ignore `event.repeat` for `node.delete`.
  - Add `state.deletePrompt` to the existing explicit modal guard alongside About, Preferences, Unsaved, and Save Conflict. The existing `[role="dialog"]` target guard remains as defense in depth; it is not a substitute for the explicit state guard.

### 4.2 Prompt lifecycle and commit

Add UI-only `deletePrompt: DeletePromptState | null` to `frontend/src/model/store.ts`. It contains the requested `topIds` plus the initially displayed plan snapshot; the snapshot is never trusted for confirmation. It is not document state, history, or dirty state.

- `deleteSelection(): boolean`:
  - Resolve targets; if none, return false without a status hint or cursor fallback.
  - Call `planDelete`; on error set an error status and change nothing.
  - If `removedCount >= DELETE_CONFIRM_THRESHOLD`, store the prompt/display snapshot and return without mutation.
  - Otherwise call `commitDeletePlan` immediately with that fresh plan.
- `confirmDeletePrompt(): boolean`:
  - Re-run `planDelete(currentDoc, prompt.topIds)` against the current document.
  - On failure, clear the prompt, set an error status, and do not mutate.
  - On success, pass the **fresh** plan—including fresh counts, removed IDs, and reference warnings—to `commitDeletePlan`; never commit the displayed snapshot.
- `cancelDeletePrompt()` clears only the prompt and restores focus as described below.
- Clear `deletePrompt` on commit, cancellation, revalidation failure, and every lifecycle path that replaces or clears document/repair state, explicitly including both `applyOpenedFile` outcomes and `finishRepairIfClean`.

`commitDeletePlan(plan)` must:

1. Capture pre-delete document/view data and call `deleteNodes` with an injected environment (`now: () => Date.now() * 1000`, current `nextId`). Revalidation failure remains atomic.
2. Reconcile both panes using the exact algorithm in §4.3.
3. Clear `pendingEditorError`, `pendingEditorDraft`, and `focusFieldRequest` only when they reference removed nodes; close `contextMenu` if its target was removed; clear `deletePrompt`.
4. Run `reconcileClipboard(nextDoc, state.clipboard)`: invalid cut payloads are cleared, while copy snapshots remain intact.
5. Commit one history entry labelled `Delete` with `viewBefore` and `viewAfter` from §4.3.
6. Increment `focusTreeRequest` after every successful immediate or confirmed deletion so focus does not return to a detached row.
7. Set the exact status and warning kind defined in §4.4.

### 4.3 Exact post-delete and undo/redo view behavior

For **each pane independently**, before mutation snapshot `beforeVisible = getVisibleRows(doc, pane.expanded)` and the existing view focus. Use that pane's own expansion, selection, cursor, and anchor—even for the inactive pane.

After deletion:

1. Remove all `removedIds` from `expanded` and `selection`; preserve every surviving ID and the active pane.
2. For a removed cursor or anchor, compute its replacement from `beforeVisible` and the removed-ID set:
   - Start immediately after that ID's old visible index and choose the first surviving row.
   - If none exists, scan backward from the old index and choose the nearest preceding surviving row.
   - If the old ID was not present in `beforeVisible`, or no neighboring survivor exists, use the first surviving row in `beforeVisible`, else `null`.
   - Compute cursor and anchor replacements independently with this same rule; surviving cursor/anchor IDs remain unchanged.
3. Pass the filtered selection/expansion and computed cursor/anchor into `reconcilePaneState`. The explicit surviving fallback prevents its generic `selection[0] ?? visible[0]` fallback from incorrectly jumping to “Bookmarks Menu”.
4. Snapshot `viewAfter` only after both panes are reconciled.

For history restoration:

- Extend `PaneFocus` with optional `restoreExpandedIds?: NodeId[]`; do not snapshot or rewind complete expanded sets.
- Update `applyViewFocus` to expand ancestors of both restored `selection` **and** restored `cursorId`, then add `restoreExpandedIds`, filter to existing non-empty containers, and reconcile visibility.
- For a delete's `viewBefore` only, populate each pane's `restoreExpandedIds` with the IDs in `removedIds` that were expanded in that pane immediately before deletion. Thus undo restores the pre-delete selection/cursor and re-expands only the deleted subtree containers that had been expanded. Unrelated expansion state is not rewound.
- Redo uses `viewAfter` without deletion-specific expansion restoration; normal reconciliation prunes expanded IDs that no longer exist.
- Tests must cover (a) selection-based folder delete, (b) cursor-fallback delete with empty selection, and (c) an expanded deleted subtree, asserting selection/cursor/expansion in both panes after delete, undo, and redo.

### 4.4 Exact counts, messages, and dialog semantics

Use `T = topIds.length`, `N = removedCount`, and `W = placeReferenceCount`. Define `itemWord = T === 1 ? "item" : "items"`, `nodeWord = N === 1 ? "node" : "nodes"`, `undoShortcut = isMac ? "Cmd+Z" : "Ctrl+Z"`, and, for a single top-level node, `name = getDisplayName(node) || "(untitled)"`. The following templates use JavaScript-style `${...}` interpolation and are normative for tests:

- Dialog summary: `This will delete ${T} ${itemWord} (${N} ${nodeWord} including descendants).`
- Dialog kind breakdown: list non-zero kinds in fixed order—folders, bookmarks, separators, opaque nodes—and their counts must sum to `N`.
- Single-top-level status: `Deleted "${name}" (${N} ${nodeWord}) — ${undoShortcut} to undo`.
- Multi-top-level status: `Deleted ${T} items (${N} nodes) — ${undoShortcut} to undo`.
- When `W = 1`, append exactly: ` — Warning: 1 smart bookmark references a removed node through a place: parent query; the reference was left unchanged.`
- When `W > 1`, append exactly: ` — Warning: ${W} smart bookmarks reference removed nodes through place: parent queries; the references were left unchanged.`
- Use status kind `warning` whenever `W > 0`, otherwise `info`. The dialog shows the same warning without the status-message leading dash.
- Dialog undo hint: `You can undo this with ${undoShortcut} while it remains in the undo history.` Do not claim history lasts until the app closes; history is bounded (currently 100 entries).

Create `frontend/src/ui/DeleteConfirmDialog.tsx` using existing modal styling and semantics:

- `role="dialog"`, `aria-modal="true"`, `aria-labelledby` for the heading, and `aria-describedby` for the summary/warning.
- Cancel focused by default; destructive Delete button using a token-based `.dialog-button.danger` style; test IDs `delete-confirm` and `delete-cancel`.
- Esc/backdrop/Cancel cancel; Tab/Shift+Tab cycle between enabled dialog buttons; dialog keydown stops propagation.
- On cancel, restore previous focus only if that element is still connected; otherwise focus the tree. On confirmed deletion, rely on the store's `focusTreeRequest` bump rather than focusing a detached row.
- Render from `AppShell` while `deletePrompt` exists; all global shortcuts remain blocked by the mandatory explicit modal guard.

## 5. Key handling edge cases

- `Delete` inside Title/URI/Tags inputs deletes characters; `Backspace` in the tag input removes the last draft chip as today; neither triggers node deletion.
- Shift/Delete, primary/Delete, and alt/Delete are unbound. Plain `Delete` only; macOS tree `Backspace` is the sole additional binding.
- On Windows/Linux, tree `Backspace` remains unbound (Left moves to parent).
- Test auto-repeat in an AppShell/component test with `fireEvent.keyDown(window, { key: "Delete", repeat: true })`. `ModifierEvent` has no `repeat` field, so keymap unit tests cover mapping/modifiers only, not repeat suppression.
- Focus on splitter/resizer/menu/dialog/toolbar/inspector never dispatches delete.
- Mixed protected/normal selections delete only normal payload nodes; protected-only selections are disabled/no-op with no cursor fallback and no status hint.
- Empty selection after Esc with a surviving cursor row deletes that cursor row/subtree.
- Existing capture-phase drag suppression in `frontend/src/dnd/TreeDndContext.tsx` remains authoritative; add a regression test proving Delete does not mutate during dragging.

## 6. Dangling references, sorting, and Firefox compatibility

- Surviving `place:parent=<deleted-guid>` references are left byte-for-byte untouched. Detection follows §3.2; unknown-field references are neither scanned nor changed.
- Show the warning in the large-delete dialog and append it to status after every successful delete when `W > 0`. Warning status never blocks save.
- Add a seventh case to `frontend/scripts/m9-firefox-acceptance.mjs` that:
  - Creates or selects a normal folder subtree and a **surviving bookmark outside that subtree** whose URI is `place:parent=<deleted-folder-guid>&queryType=1` (reusing the case-3 fixture pattern, but with an external referrer).
  - Deletes the folder through the real `deleteNodes` operation, saves through `prepareSave`, restores into a disposable Firefox profile, and exports again.
  - Sets `expectedNodeCount` from the post-delete document; asserts every deleted GUID is absent, surviving node identities/counts are correct, and the external smart bookmark still exists with exactly the original dangling URI after Firefox round-trip.
  - Updates the script header/case documentation and `docs/m9-acceptance.md`. FBM candidate validation alone is not evidence of Firefox acceptance because it has no cross-GUID reference check.
- Deleting a separator removes that boundary from future sorting. Add a concrete test with bookmark children `[b, separator1, a, separator2, c]`: delete `separator1`, sort, and verify the first section becomes `[a, b]` (bookmarks cross the former boundary) while `separator2` remains fixed at its post-delete section boundary and `c` remains after it.

## 7. Tests and verification

1. **Schema reference tests** (`frontend/src/schema/places/references.test.ts`):
   - Detection/copy parity for case-insensitive `place:`, optional `?`, `&` parameters, first `=`, exact `parent` key, exact GUID values, non-matches, and multiple matches.
   - Unknown fields and non-bookmark/raw non-string URI values are not scanned; surviving referencing bookmarks are deduplicated.
2. **Unit — new `frontend/src/model/delete.test.ts` / operations tests**:
   - `resolveDeleteTargets`: selection payload wins; ancestor/descendant pruning; built-ins/extra roots excluded; mixed selection; locked-only and stale-only non-empty selections return empty without cursor fallback; empty selection uses a deletable cursor; null/locked cursor returns empty.
   - `planDelete`: strict empty/missing/locked rejection before payload filtering (including `[lockedId, normalId]`); total/kind counts; D14 atomicity across multiple built-ins; exact D14 label; opaque subtrees; reference IDs/counts; deterministic ordering.
   - `deleteNodes`: leaf/subtree removal, surviving parent children/`lastModified`, exact raw-field preservation, no timestamp changes to deleted nodes, unchanged `nextId`, and the original-state result on every rejected plan; store tests separately assert that rejection creates no history entry.
   - `prepareSave` after deleting all children of a normal folder (empty `children` omitted, indexes normalized, zero errors) and after deleting a non-last child of a built-in root.
   - Separator deletion followed by sorting using the concrete §6 case.
3. **Store/history tests** (`store.test.ts`, history/commands tests):
   - Command enabled/disabled states and dispatch; immediate delete; threshold boundaries (`threshold - 1`, `threshold`, above); cancel and confirm.
   - Stale-prompt confirmation re-runs `planDelete` and uses fresh results; revalidation failure is atomic; prompt resets on open ok/repair and repair-completion paths.
   - Exact per-pane cursor/anchor fallback using each pane's own pre-delete visible rows, including inactive-pane, next-row, previous-row, first-surviving-row, and null-fallback cases.
   - Both-panes selection/cursor/expansion after delete/undo/redo for all three §4.3 scenarios; unrelated expansion is not rewound; `nextId` high-water and saved-revision dirty transitions remain correct.
   - Pending editor/focus cleanup, context-menu cleanup, cut invalidation/copy survival, exact status strings/counts, warning kind, and `focusTreeRequest` after immediate and confirmed deletes.
4. **Component tests** (`DeleteConfirmDialog` / AppShell):
   - Exact dialog summary/breakdown/warning; Cancel default focus; Tab trap; Esc/backdrop/Cancel with no mutation; confirm uses fresh results; global shortcuts blocked; successful confirm restores tree focus rather than a detached row.
   - Repeat suppression via a real `KeyboardEvent`/`fireEvent.keyDown` in AppShell; Delete inside inputs edits text; modified Delete combinations do nothing.
5. **Playwright e2e** (`frontend/e2e/delete.spec.ts`):
   - Plain bookmark, cursor fallback, multi-selection, folder subtree, small immediate delete, large confirm/cancel, undo/redo, D14 rejection, locked-only no-op, text-input safety, macOS Backspace where supported, cut/copy interaction, save/reopen validity, and no deletion while dragging.
6. **Firefox acceptance**: seventh real-restore case in §6; update expected case count/results documentation.
7. **Go tests**: none expected because there are no Go changes.
8. **Final verification after implementation**: run `make typecheck`, `make test`, `make test-e2e`, `make test-firefox`, and `make build` (or their `wails3 task` equivalents). Report any unrun real-WebView/per-OS checks explicitly; do not install missing system/browser tooling without maintainer approval.

## 8. Documentation updates

Make these updates in the associated implementation/documentation commits; do not describe delete as implemented before the code and verification land.

- `docs/implementation-plan.md`:
  - Record the maintainer-approved D2 revision in the header/confirmed decisions and §16.2: delete is approved/in scope as this follow-up; creation remains out of scope.
  - Update §1 scope, §7 operation table and undo/view wording (restored cursor ancestors plus narrow delete expansion restoration), §9 shortcut table, §11 D14 wording, §13 tests, §14 layout (`model/delete.ts`, `model/deletePresentation.ts`, `DeleteConfirmDialog`, `e2e/delete.spec.ts`), §15 with a decisive Delete milestone entry after Preferences, §16.2 D14 to include delete, and §17 scope-creep wording to prohibit creation rather than delete.
- `README.md`: update current status only when implemented; add Delete/macOS Backspace shortcut documentation, target/cursor/confirmation/undo behavior, built-in-root/D14 note, and dangling-`place:` limitation.
- `AGENTS.md`: update current status when implemented; add delete atomicity/lock/D14/schema-reference/view-restore guardrails; change Firefox acceptance from six to seven cases.
- `docs/milestones.md`: append a Delete milestone/verification section in the existing historical style; do not leave an undecided alternative.
- `docs/m9-acceptance.md`: update the header, §1 case count, results table, seventh-case details, and manual checklist for delete/undo/confirmation/D14/macOS Backspace/focus restoration.
- `docs/delete-feature-plan.md`: mark implementation/verification complete only after all required checks pass.

## 9. Suggested implementation order / Conventional Commits

1. `docs: record D2 revision for delete` — authoritative scope/decision updates and approved-D2/plan status; no application behavior change.
2. `feat: add delete planning and operation` — schema reference helper, `delete.ts`, `deleteNodes`, strict locks/D14/atomicity, reference/count/serializer unit tests.
3. `feat: wire Delete key with confirmation and undo` — keymap/commands/store/history/view reconciliation/dialog/CSS, component and store tests.
4. `test: cover delete e2e and Firefox acceptance` — Playwright spec, seventh Firefox case, acceptance documentation.
5. `docs: document delete behavior and shortcuts` — README/AGENTS/milestones/final specification status updates.

Stop at the milestone boundary for maintainer review. No Go or system dependency changes are expected; follow the tooling approval rule if anything is missing.

## 10. Acceptance criteria checklist

- [x] D2 revision and delete-only scope are explicitly recorded; node creation and context-menu Delete remain out of scope.
- [x] Delete on a selected plain item/selection/folder removes the intended nodes; empty selection uses the cursor; every non-empty locked/stale-only selection avoids cursor fallback.
- [x] Strict planning rejects empty/missing/locked input atomically; UI mixed selections intentionally filter locked nodes before strict planning.
- [x] Folder deletion removes all descendants; surviving parent children/timestamps update; empty normal folders and non-last built-in-root child deletion serialize validly; undo restores exact subtree identities/order/raw fields/timestamps and never lowers `nextId`.
- [x] Built-in/extra roots remain locked; D14 uses the exact friendly-label error and blocks the whole operation without partial mutation/history.
- [x] Confirmation appears exactly at `removedCount >= 10`; dialog/status distinguish top-level items from total nodes, show consistent kind counts/warnings, and Cancel/Esc/backdrop change nothing.
- [x] Confirmation revalidates the current document and commits only a fresh plan; prompt state is cleared on every commit/cancel/error/document-lifecycle path.
- [x] Both panes use their own pre-delete visible rows for cursor/anchor fallback; undo/redo restores selection, cursor, and only the narrowly required deleted-subtree expansion without rewinding unrelated expansion.
- [x] Successful immediate/confirmed deletes restore tree focus; the delete prompt explicitly blocks global shortcuts; repeated keydown is ignored in AppShell.
- [x] Text inputs, menus/dialogs/inspector/toolbars/splitters, modified Delete combinations, repair mode, missing/invalid documents, and active dragging never trigger unintended deletion; macOS tree Backspace works only on macOS.
- [x] Pending editor/focus state and context menu are reconciled; cut clipboard is invalidated when necessary; copy snapshots survive; dirty/saved-revision behavior remains correct.
- [x] Schema-owned detection matches copy parser semantics; surviving `place:` references and unknown fields remain untouched; warnings use unique surviving bookmark counts and warning status.
- [x] Separator deletion/sorting, unit/component/e2e tests, seventh real Firefox round-trip with an unchanged external dangling URI, typecheck, and build all pass; all listed documentation is updated; no unrelated features are added.

## 11. Verification record (2026-12-27)

- `make check` passed: version synchronization, frontend typecheck, Go tests, **314 Vitest tests**, and **32 Chromium Playwright tests**.
- `make build` passed and produced the Linux Wails binary.
- Real Firefox restore acceptance passed **7/7 cases**. The delete case round-tripped **267 bookmarks / 298 nodes** and preserved the external dangling `place:` URI byte-for-byte.
- Real-WebView and per-OS manual checks, packaging/install certification, signing, and notarization were **not run**; they remain release tasks in `docs/m9-acceptance.md`.
