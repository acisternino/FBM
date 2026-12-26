# Implementation change plan — Delete key / delete operation

Status: **proposal only — not implemented and not part of the current MVP**; no application code has been implemented.
Repository: this project checkout (Wails v3 + Go shell + React/TypeScript frontend).

## 1. Goal

Add an undoable **Delete** operation triggered by the `Delete` key:

- Works on a **plain item** (bookmark, separator, opaque node).
- Works on the **current selection** (multi-selection; topmost payload; selected descendants pruned).
- Works on an **entire folder** (folder + complete subtree).
- Confirmation dialog **only for large deletes**.
- When there is **no selection**, Delete falls back to deleting the **cursor row**.
- On macOS, a tree-focused `Backspace` also triggers Delete (in addition to `Delete`).
- Dangling `place:` references are left untouched and documented, with a non-blocking warning where practical.

If approved, this proposal would reopen settled decision **D2** for delete only. Until then, D2 remains unchanged: delete and node creation are outside the current MVP.

## 2. Settled decisions for this change

| Topic | Decision |
|---|---|
| Confirmation | Only for **large deletes**. Initial threshold: **10 or more distinct nodes removed in total, including folder descendants**. Implement as an exported named constant `DELETE_CONFIRM_THRESHOLD = 10` in `frontend/src/model/delete.ts` (easy to adjust). Below threshold → immediate deletion. |
| Target rule | If the active pane's selection is non-empty: delete its operable selection payload (`payloadSelection`: locked nodes excluded, topmost selected nodes only; folders remove full subtrees). If the selection is **empty**: delete the **cursor row** if it exists and is deletable. If selection exists but yields no operable payload (e.g. only built-ins selected), do **not** fall back to the cursor: no-op/disabled. |
| Folders | Deleting a folder removes the folder and every descendant recursively. Parent's `children` loses the top-level deleted IDs; parent `lastModified` is bumped. |
| Atomicity | Validate the entire plan before mutating. Any rejected target/guard means nothing is deleted, no history entry, no partial effects. |
| Confirmation dialog | For removals ≥ threshold: modal `DeleteConfirmDialog` showing total count + kind breakdown and any `place:` reference warning. Default focus **Cancel**; destructive **Delete** button; Esc/backdrop cancel; focus trap/restore. Cancel changes nothing. |
| Small deletes | Immediate, undoable via history; status message includes removed count and Undo hint. |
| macOS key | `Delete` everywhere; additionally `Backspace` when a tree pane is focused on macOS. Not mapped to delete on Windows/Linux. |
| Key repeat | Ignore repeated `Delete` keydown events (`event.repeat`) so holding the key cannot delete multiple items/dialogs. |
| Focus scope | Delete only dispatches when focus is in a tree pane (same gating as tree commands); ignored inside text/tag inputs, selects, menus, dialogs, context menu, inspector, splitter/resizer. Text-input `Delete`/`Backspace` continues editing text normally. |
| Locks | Built-in roots (`menu________`, `toolbar_____`, `unfiled_____`, `mobile______`), document root, preserved legacy/extra root-level subtrees are non-deletable (`isLockedForMutation`). Mixed selections skip locked nodes via `payloadSelection`; selections with no operable nodes are disabled. |
| D14 | A deletion that would empty a built-in root is rejected atomically with a clear message naming the friendly root label. Multi-selection where another built-in becomes empty blocks the whole delete. |
| Repair mode | Delete is disabled in repair mode (raw documents only allow repair actions/targeted fixes) and with no document open. |
| Dangling references | Never rewrite/remove surviving `place:` queries or unknown-field references. Detect surviving bookmark `uri` values containing `parent=<removedGuid>` tokens for removed guids; surface a non-blocking warning (dialog and/or status). Unknown-field references are untouched and documented as a limitation. |
| Undo/redo | One undoable `Delete` history command per user action; undo restores every removed node with exact `guid`/`id`/raw fields/children order/timestamps; redo deletes again. `nextId` high-water mark never decreases. Saved-revision dirty tracking follows existing rules (undo back to saved revision marks clean). |
| Scope exclusions | No node creation; no context-menu Delete item unless trivial (shortcut-only is the requirement); no trash/recycle-bin; no deletion while dragging; no deletion of locked/extra root data. |

## 3. Model layer

Create `frontend/src/model/delete.ts` (pure helpers; no React/DOM):

- `DELETE_CONFIRM_THRESHOLD = 10`.
- `resolveDeleteTargets(doc, pane): NodeId[]`:
  - `selection = pane.selection` filtered to existing nodes;
  - if `selection.length > 0` → `payloadSelection(doc, selection)` (returns `[]` when only locked nodes; no cursor fallback);
  - else if `pane.cursorId` exists, is not locked (`!isLockedForMutation`) → `[cursorId]`;
  - else `[]`.
- `planDelete(doc, ids): { ok: true; topIds: NodeId[]; removedIds: NodeId[]; removedCount: number; counts: { folders; bookmarks; separators; opaque } } | { ok: false; error: string }`:
  - Validate non-empty ids, all exist, none locked; resolve payload via `payloadSelection`;
  - Collect every subtree id with `getSubtreeIds(doc, id)` in pre-order, dedupe; count kinds (opaque count too);
  - D14 check before mutation: for each `BUILTIN_FOLDER_ROOTS` present, if any direct child is among the top-level payload and removing them would leave zero children → error `Cannot empty the built-in root "<friendly label>".` (use `getDisplayName(root)` or built-in label); atomic.
  - Optional `place:` reference detection helper `countPlaceReferencesToIds(doc, removedIds)` scanning surviving nodes (excluding removed subtree) whose raw `uri` is a string starting with `place:` and has a `parent=<guid>` parameter whose guid is in `removedIds`; return count + referencing ids. Do not mutate.
- `deleteNodes(state, ids, env): OperationResult` in `frontend/src/model/operations.ts` (or in delete.ts re-exported via operations) using `planDelete`:
  - On failure return `{ state, ok:false, changed:false, error }`.
  - Build new `nodes` map without every removed id;
  - For each affected parent of a top-level id: filter those ids from `parent.children`; set `raw = touchNodeRaw(parent.raw, now)` (bump parent `lastModified` clamped ≥ `dateAdded`);
  - Do not bump deleted nodes’ timestamps (they are gone); preserve `nextId` exactly; return `{ state: { ...state, nodes: newNodes, dirty: true }, ok:true, changed:true, removedIds, warnings? }` (extend `OperationResult` with optional `removedIds?: NodeId[]` or return local result type compatible with store).
  - Deleting all children of a normal folder leaves an empty folder (`children: []` in memory; save candidate omits `children` as already implemented); no D14 guard for normal folders.
  - Opaque nodes are deletable as whole subtree; locked extra-root nodes rejected by plan validation.
- No schema/adapter changes needed; `buildNormalizedCandidate`/`prepareSave` already normalize indexes and omit empty `children`. Validation of save candidate should pass after valid deletions.

## 4. Store / command / history integration

- `frontend/src/keys/keymap.ts`:
  - Add CommandId `"node.delete"`.
  - `SHORTCUT_SPECS` optional `{ key: "Delete" }` for label/docs; map `Delete` with no primary/alt/shift modifiers (or accept only plain Delete); on `isMac`, map tree-focused `Backspace` (no modifiers) to `node.delete`; ensure text-input context returns only Enter/Esc as today.
- `frontend/src/model/commands.ts`:
  - `COMMAND_LABELS["node.delete"] = "Delete"`.
  - `isCommandEnabled("node.delete", state)`: document present, not repair mode, no document errors, pending-draft/error does not block deletion, and `resolveDeleteTargets(doc, activePane).length > 0`.
  - `dispatchCommand`: call `state.deleteSelection()`.
- `frontend/src/ui/AppShell.tsx`:
  - Include `node.delete` in the tree-command focus gating (must originate from `[data-pane-tree]`/body/null, not inputs/menus/dialogs/inspector).
  - Guard `if (event.repeat && resolution.command === "node.delete") { event.preventDefault(); return; }` (or earlier) to prevent repeated deletion.
- `frontend/src/model/store.ts`:
  - New UI state: `deletePrompt: DeletePromptState | null` containing at least `{ topIds: NodeId[]; removedIds: NodeId[]; removedCount: number; counts: {...}; placeReferenceCount: number }`. Reset it on document close/open as appropriate (modal blocks normal UI; still clear in lifecycle resets).
  - New actions:
    - `deleteSelection(): boolean` (or `requestDelete()`): get active pane, resolve targets; if none no-op/false (maybe status hint when selection had only locked nodes? optional: "No deletable items."); compute `planDelete`; on error set status error and return false (no prompt); if `removedCount >= DELETE_CONFIRM_THRESHOLD` → set `deletePrompt` from plan and return true (no mutation yet); else execute deletion immediately (`commitDeletePlan`).
    - `confirmDeletePrompt()`: re-validate current document/store prompt (modal prevents other changes); execute deletion; clear prompt.
    - `cancelDeletePrompt()`: clear prompt; no mutation.
  - `commitDeletePlan(plan)`:
    - Use `createOperationEnv({ now: () => Date.now() * 1000, nextId: doc.nextId })`; call `deleteNodes(doc, plan.topIds, env)`;
    - Build next view state:
      - Before snapshot focus for both panes (`snapshotViewFocus`), using existing helpers.
      - For each pane: remove removedIds from `expanded`; filter removedIds from `selection`; if cursor/anchor removed, choose fallback cursor from previous visible rows (the nearest surviving row at the deleted cursor's position or after it; previous if no later row; otherwise first visible/null) and set anchor accordingly; preserve surviving selections/other pane; reconcile with `reconcilePaneState` as needed. Active pane unchanged.
      - Clear `pendingEditorError`, `pendingEditorDraft`, `focusFieldRequest` when referencing removed nodes; close `contextMenu` if target removed; clear `deletePrompt`.
      - Clipboard: `reconcileClipboard(nextDoc, state.clipboard)` (existing pattern) so cut clipboard referencing removed nodes is invalidated/cleared; copy snapshot stays intact.
    - `history = commitHistory(history, nextDoc, { label: "Delete", viewBefore, viewAfter })` so undo restores exact doc + both panes' selection/cursor (existing `applyViewFocus`).
    - Status message: e.g. single folder/top-level item: `Deleted "<name>" (N items) — Ctrl/Cmd+Z to undo`; multi: `Deleted N items (M nodes) — Ctrl/Cmd+Z to undo`; append place-reference warning when count > 0: `— W warning(s): smart bookmarks reference a removed folder` (tests assert substring). Close/clear pending states; dirty marker updates via history savedRevision.
  - `undo()`/`redo()` existing behavior restores deletion exactly; verify selection/view focus via `applyViewFocus` when restored nodes were removed; if deleted folder/parent expansion matters, existing restore logic should reconcile/expand parents (add tests; adjust only if needed).
- `frontend/src/ui/DeleteConfirmDialog.tsx`:
  - Modal matching existing dialog styling (`modal-backdrop`, `modal-panel`, `role="alertdialog"` or `dialog` + `aria-modal`, labelled heading e.g. `Delete large selection?`).
  - Content: summary line `This will delete N items.` plus kind breakdown (`x folders, y bookmarks, z separators[, w opaque nodes]`), optional list/first titles (not required), warning line if `placeReferenceCount > 0` (`N smart bookmark(s) use place: queries referencing the removed folder(s); those queries are left unchanged.`), note undo hint (`You can undo this with Ctrl/Cmd+Z until you close the app.` or similar).
  - Buttons: **Cancel** default focus, **Delete** destructive (`dialog-button danger` style added) with test ids `delete-confirm` / `delete-cancel`; Esc/backdrop cancel; Tab trap cycles Cancel/Delete; restore focus to previous element on close. Render from `AppShell` when `deletePrompt` exists; shortcuts blocked while open (existing modal guard list in AppShell must include preferences/about/deletePrompt/saveConflict/unsaved or rely on dialog keydown; ensure global shortcuts disabled while prompt open).
  - Optional additional CSS `.dialog-button.danger` (error/accent red) using existing error tokens.
- `frontend/src/model/types.ts`: extend `OperationResult` with `removedIds?: NodeId[]` (or define in delete module).

## 5. Key handling edge cases

- `Delete` inside Title/URI/Tags inputs deletes characters (text-input guard); `Backspace` in tag input removes last draft chip as today; never triggers node deletion.
- `Delete` with Shift/primary/alt: not bound to delete (return null) unless explicitly chosen; `Shift+Delete` should not accidentally bypass confirmation. Plain `Delete` only.
- `Backspace` on macOS tree focus = delete; on Windows/Linux Backspace remains unbound in tree (Left is parent). Unit test keymap with `isMac` true/false.
- Held key auto-repeat: AppShell ignores repeated `node.delete` resolution; e2e/unit test simulate repeat (if feasible; keymap unit + handler test).
- Focus on splitter/resizer/menu/dialog/toolbar/inspector: no delete command dispatch.
- If selection has protected built-ins + normal nodes: normal nodes are deleted, locked skipped; if only protected → disabled/no-op; no cursor fallback.
- No selection after Esc with cursor still on a row: Delete removes cursor row/subtree per confirmed decision.

## 6. Dangling references and Firefox compatibility

- Deleting a folder removes its guid; surviving `place:parent=<deleted-guid>` references (including smart bookmarks) are left untouched. `countPlaceReferencesToIds` only detects string `uri` values starting with `place:` with a `parent=<guid>` query token; unknown-field references are not scanned.
- If `placeReferenceCount > 0`: show warning in confirmation dialog and append warning to status message after deletion. No rewriting/removal.
- Update Firefox acceptance script (`frontend/scripts/m9-firefox-acceptance.mjs`) with a seventh saved-output case that deletes a folder subtree and/or bookmark via the real delete operation, saves via the existing pipeline, restores in a disposable Firefox profile, and verifies remaining nodes/counts/identities. Update `docs/m9-acceptance.md` case count/details.
- Deleting a separator merges adjacent sections for future sorting (document/test maybe); deleting a folder referenced by place query does not fail save/import validation.

## 7. Tests

1. **Unit — new `frontend/src/model/delete.test.ts` / operations tests**:
   - `resolveDeleteTargets`: selection payload wins; pruned ancestor+descendant; built-ins/extra-root excluded; mixed selection; selection-only locked returns empty (no cursor fallback); empty selection + cursor row fallback; empty selection + cursor null/locked returns empty.
   - `planDelete`: counts total removed including subtree, kind breakdown, errors for locked/missing/empty/D14; atomic D14 when multiple built-ins affected; `nextId` unchanged; empty folder parent; opaque subtree; place reference counting detects `parent=<removedGuid>` only among surviving nodes.
   - `deleteNodes`: removes leaf, subtree, updates parent children/lastModified, removes all descendant nodes, no-op failure leaves state identical; no mutation on rejected plans.
   - Undo/redo exact restoration (identities/timestamps/order) and high-water mark preservation; dirty saved revision transitions.
2. **Store tests** (`store.test.ts` / commands/keymap tests):
   - Delete key command mapping (Delete; macOS Backspace only when isMac, not text input); command enabled/disabled states (no doc, repair mode, locked-only, selection/cursor target); dispatch calls delete.
   - Immediate small delete status + history entry + undo/redo; threshold boundary (`DELETE_CONFIRM_THRESHOLD - 1` immediate, `= threshold` prompt, > threshold prompt); cancel prompt leaves everything unchanged; confirm executes.
   - Selection/cursor/expanded reconciliation in both panes (cursor fallback neighbor/previous/parent; deleted selection removed; active pane; inspector state); pendingEditorError/Draft/focusFieldRequest cleanup; context menu closed; cut clipboard invalidated/copy snapshot survives; savedRevision dirty behavior; deletion of folder with place refs warning; no fallback to cursor when selection only locked.
3. **Component tests** (`DeleteConfirmDialog` / AppShell):
   - Large delete opens dialog with count/breakdown/warning; Cancel focused by default; Tab trap; Esc/backdrop/Cancel close with no mutation and restore focus; Delete executes; global shortcuts blocked while dialog open; delete key repeat suppressed; Delete inside input edits characters; status shows Undo hint.
4. **Playwright e2e** (`frontend/e2e/delete.spec.ts`):
   - Open rich/minimal fixture; select plain bookmark → press Delete → row gone, status count changed, undo restores, redo deletes; clear selection (Esc) with cursor row → Delete removes cursor row; multi-selection delete; select folder with children → below-threshold immediate or construct large fixture/provider to trigger confirmation; confirm/cancel paths; D14 blocked with message/no change; built-in selection skipped/no-op; Delete inside title input edits text; cut clipboard interaction; save after delete writes valid JSON; Firefox/persistence unaffected.
5. **Go tests**: none expected (no Go changes).
6. **Docs verification**: README shortcut table includes Delete (plus macOS Backspace note) and behavior; implementation plan D2 revised + new delete semantics; AGENTS status/guardrails; docs/milestones add delete section; docs/m9-acceptance manual checklist/firefox cases updated.

## 8. Documentation updates

- `README.md` Keyboard shortcuts: add Delete row (selection / cursor fallback; folders remove subtree; large deletes ask confirmation; macOS `Delete` or `Backspace` in tree; text inputs unaffected; Undo restores). Maybe add a short "Deleting items" paragraph under What it does/Preferences? Keep concise.
- `docs/implementation-plan.md`: revise D2 (delete now in scope, create still out), add delete operation/target/confirmation/D14/place-ref semantics in §7/§6/§10/§11/§12 as appropriate, test/docs mentions.
- `AGENTS.md`: current status note add Delete; architecture guards add delete rules (atomic, D14, locks, threshold, undo, references).
- `docs/milestones.md`: append Delete implementation/verification notes in historical style (or keep in implementation plan? Add section).
- `docs/m9-acceptance.md`: seventh Firefox acceptance case and manual checklist item for delete/undo/confirmation/D14/macOS Backspace.

## 9. Suggested implementation order / Conventional Commits

1. `feat: add delete target resolution and delete operation` — model helpers (`delete.ts`), `deleteNodes`, D14/locks/ref warnings, unit tests.
2. `feat: wire Delete key with confirmation and undo` — keymap/commands/store/history/reconciliation/dialog/CSS, component/unit tests.
3. `test: cover delete e2e and Firefox acceptance` — Playwright spec, Firefox script case 7, docs/m9-acceptance updates.
4. `docs: document delete behavior and shortcuts` — README/implementation-plan/AGENTS/milestones.

Run `wails3 task typecheck`, `wails3 task test`, `wails3 task test:e2e`, `wails3 task test:firefox`, `wails3 task build` before reporting done. No Go/system dependencies expected; follow AGENTS tooling rule if anything is missing.

## 10. Acceptance criteria checklist

- [ ] `Delete` on a selected plain item/selection/folder removes the intended nodes; no selection falls back to the cursor row; selection-only locked does not fall back; selection wins over cursor.
- [ ] Entire folder deletion removes all descendants; parent children/timestamp updated; empty normal folder serializes validly; undo restores exact subtree/identities/order/timestamps.
- [ ] Built-in roots/extra-root subtrees cannot be deleted; mixed selection skips locked nodes; D14 atomic block when a built-in root would be emptied (no partial mutation/history).
- [ ] Confirmation dialog appears only when removed total ≥ `DELETE_CONFIRM_THRESHOLD` (10), shows count/kind breakdown and optional place-reference warning; Cancel default/Esc/backdrop cancels; Delete confirms; undo hint/status shown.
- [ ] Text inputs (`Delete`/`Backspace`) and menus/dialogs/inspector/splitters never trigger node deletion; tree-focused macOS Backspace maps to delete; repeated keydown ignored; shortcuts blocked while dialog open.
- [ ] Repair mode/no document disables Delete; pending editor errors/drafts/focus requests for removed nodes cleared; context menu/cut clipboard reconciled; copy snapshot survives.
- [ ] Selecting/focused/cursor/expanded state reconciled in both panes; inspector/status/dirty/saved-revision behavior correct; undo/redo restores view focus.
- [ ] Surviving `place:parent=<deleted-guid>` references untouched; warning shown when detected; documented.
- [ ] Unit/component/e2e/Firefox acceptance/build all pass; README/plan/AGENTS/milestones/m9-acceptance updated; no unrelated features (no node creation).
