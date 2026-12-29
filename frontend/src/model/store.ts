/**
 * Interactive application store (Zustand + Immer) for the shell, per-pane
 * view state, selection/cursor rules, document loading and command actions.
 */
import { createStore } from "zustand/vanilla";
import { enableMapSet, produce } from "immer";

enableMapSet();
import type {
  DocumentState,
  FileFingerprint,
  NodeId,
  PaneState,
  ViewState,
  ValidationReport,
} from "./types";
import {
  applyRawFieldEdit,
  applyRepair,
  createOperationEnv,
  describeRawOccurrenceForInspector,
  getDisplayName,
  getRawOccurrenceFieldValue,
  loadPlacesBackup,
  nextIdFromRaw,
  prepareSave,
  projectToDocument,
  validateFieldEdit,
  type OccId,
  type RawDocument,
} from "../schema/places/adapter";
import {
  getCommandTargets,
  getVisibleRows,
  payloadSelection,
  reconcileCollapse,
  reconcilePaneState,
  resolvePasteTarget,
  selectInsertedInPane,
  selectRange,
  toggleSelection,
} from "./selection";
import {
  applyDrop,
  deleteNodes,
  editNode as editNodeOperation,
  insertFolderInside,
  insertSeparatorBelow,
  moveNodes,
  type NodeEditPatch,
} from "./operations";
import {
  createTitleComparator,
  describeSortMessage,
  sortFolder as sortFolderOperation,
} from "./sort";
import type { DropMode, DropTarget } from "./dnd";
import {
  DELETE_CONFIRM_THRESHOLD,
  planDelete,
  resolveDeleteTargets,
  type DeletePlan,
} from "./delete";
import { deleteStatusMessage } from "./deletePresentation";
import { getOpenInFirefoxError } from "./openInFirefox";
import { isExtraRootSubtree } from "./guards";
import { isMacPlatform } from "../keys/platform";
import {
  copySelection as buildCopyClipboard,
  createClipboard,
  cutSelection as buildCutClipboard,
  isCutClipboardValid,
  pasteClipboard as pasteFromClipboard,
  type ClipboardState,
} from "./clipboard";
import {
  commitHistory,
  createHistory,
  markHistorySaved,
  redoHistory,
  undoHistory,
  type HistoryState,
  type ViewFocus,
} from "./history";
import type {
  FileProvider,
  OpenedFile,
  SavedFile,
} from "../platform/fileProvider";
import { isWailsRuntime, quitApplication } from "../platform";
import {
  INSPECTOR_DEFAULT_WIDTH,
  INSPECTOR_MAX_WIDTH,
  INSPECTOR_MIN_WIDTH,
} from "./layout";
import {
  DEFAULT_PREFERENCES,
  isFontSizePreset,
  isSaveFormat,
  isThemePreference,
  parsePreferences,
  serializePreferences,
  type FontSizePreset,
  type Preferences,
  type SaveFormat,
  type ThemePreference,
} from "./preferences";
import { applyPreferencesToDocument } from "../ui/preferencesApply";

export type PaneId = "left" | "right";

export interface StatusMessage {
  id: number;
  text: string;
  kind: "info" | "warning" | "error";
}

export interface RepairSnapshot {
  raw: RawDocument;
  validation: ValidationReport;
}

export interface RepairHistoryEntry {
  label: string;
  before: RepairSnapshot;
  after: RepairSnapshot;
}

export interface RepairState {
  raw: RawDocument;
  validation: ValidationReport;
  filePath: string | null;
  fingerprint: FileFingerprint;
  selectedOccId: OccId | null;
  past: RepairHistoryEntry[];
  future: RepairHistoryEntry[];
}

export type EditableField = "title" | "uri" | "tags";

export interface PendingEditorError {
  nodeId: NodeId;
  field: EditableField;
  error: string;
}

export interface FocusFieldRequest {
  nodeId: NodeId;
  field: EditableField;
  nonce: number;
}

export interface EditFieldResult {
  ok: boolean;
  changed: boolean;
  noOp?: boolean;
  error?: string;
  warning?: string;
}

export interface PaneSelectionModifiers {
  toggle?: boolean;
  range?: boolean;
}

export interface CursorMoveOptions {
  extendSelection?: boolean;
  preserveSelection?: boolean;
}

export type CursorMovement = "up" | "down" | "home" | "end" | "pageUp" | "pageDown";

export interface UnsavedPromptState {
  action: "open" | "quit";
  fileName: string;
}

export interface SaveConflictPromptState {
  kind: "external-change" | "target-exists";
  intent: "save" | "saveAs";
  path: string;
  message: string;
  pendingContent: string;
  expectedFingerprint: FileFingerprint | null;
  isSaveAs: boolean;
  format: SaveFormat;
  currentFingerprint?: FileFingerprint | null;
}

export interface DeletePromptState {
  topIds: NodeId[];
  displayedPlan: DeletePlan;
}

export interface ContextMenuState {
  paneId: PaneId;
  targetId: NodeId;
  source: "pointer" | "keyboard";
  position: { x: number; y: number } | null;
}

export interface DropActionResult {
  ok: boolean;
  changed: boolean;
  noOp?: boolean;
  error?: string;
  message?: string;
}

export interface AppStoreState {
  history: HistoryState | null;
  repair: RepairState | null;
  view: ViewState;
  clipboard: ClipboardState;
  contextMenu: ContextMenuState | null;
  pendingEditorError: PendingEditorError | null;
  pendingEditorDraft: { nodeId: NodeId; field: EditableField } | null;
  focusFieldRequest: FocusFieldRequest | null;
  unsavedPrompt: UnsavedPromptState | null;
  saveConflict: SaveConflictPromptState | null;
  deletePrompt: DeletePromptState | null;
  aboutOpen: boolean;
  preferences: Preferences;
  preferencesOpen: boolean;
  preferencesLoaded: boolean;
  preferencesError: string | null;
  inspectorOpen: boolean;
  inspectorWidth: number;
  splitRatio: number;
  status: StatusMessage | null;
  persistentStatus: string | null;
  focusTreeRequest: number;
  focusTitleRequest: number;

  setStatus(text: string, kind?: StatusMessage["kind"]): void;
  clearStatus(id?: number): void;
  loadOpenedFile(file: OpenedFile): void;
  openFile(): Promise<void>;
  openStartup(): Promise<void>;
  saveDocument(): Promise<boolean>;
  saveAsCopy(): Promise<boolean>;
  resolveUnsavedPrompt(choice: "save" | "discard" | "cancel"): Promise<void>;
  resolveSaveConflict(choice: "overwrite" | "reload" | "cancel"): Promise<void>;
  openAbout(): void;
  closeAbout(): void;
  loadPreferences(): Promise<void>;
  openPreferences(): void;
  closePreferences(): void;
  setFontSize(fontSize: FontSizePreset): Promise<void>;
  setTheme(theme: ThemePreference): Promise<void>;
  setSaveFormat(format: SaveFormat): Promise<void>;
  setInspectorOpen(open: boolean): void;
  setInspectorWidth(width: number): void;
  setSplitRatio(ratio: number): void;
  setPaneScrollTop(paneId: PaneId, scrollTop: number): void;
  selectRow(paneId: PaneId, rowId: NodeId, modifiers?: PaneSelectionModifiers): void;
  activatePane(paneId: PaneId): void;
  toggleActivePane(): void;
  toggleExpanded(paneId: PaneId, rowId: NodeId): void;
  treeEnter(paneId: PaneId): void;
  treeRight(paneId: PaneId): void;
  treeLeft(paneId: PaneId): void;
  moveCursor(paneId: PaneId, movement: CursorMovement, options?: CursorMoveOptions): void;
  toggleCursorSelection(paneId: PaneId): void;
  selectAllVisible(paneId: PaneId): void;
  clearSelection(paneId: PaneId): void;
  focusTitleField(): void;
  prepareDragSelection(
    paneId: PaneId,
    rowId: NodeId,
    wasSelected: boolean,
    beforeSelection: readonly NodeId[],
  ): NodeId[];
  cutSelection(): boolean;
  copySelection(): boolean;
  pasteClipboard(): boolean;
  deleteSelection(): boolean;
  confirmDeletePrompt(): boolean;
  cancelDeletePrompt(): void;
  editNodeField(nodeId: NodeId, field: EditableField, value: unknown): EditFieldResult;
  setPendingEditorError(error: PendingEditorError | null): void;
  setPendingEditorDraft(draft: { nodeId: NodeId; field: EditableField } | null): void;
  focusPendingEditorError(): void;
  selectRepairOccurrence(occId: OccId | null): void;
  applyRepairOffer(offerId: string): boolean;
  editRawField(occId: OccId, field: EditableField, value: unknown): EditFieldResult;
  openContextMenu(
    paneId: PaneId,
    targetId: NodeId,
    position?: { x: number; y: number } | null,
  ): boolean;
  openContextMenuForCursor(): boolean;
  closeContextMenu(): void;
  openInFirefox(paneId: PaneId, targetId: NodeId): Promise<boolean>;
  addFolderInside(paneId: PaneId, targetId: NodeId): boolean;
  addSeparatorBelow(paneId: PaneId, targetId: NodeId): boolean;
  sortFolder(folderId: NodeId, paneId?: PaneId): boolean;
  dropNodes(
    mode: DropMode,
    payloadIds: readonly NodeId[],
    sourcePane: PaneId,
    targetPane: PaneId,
    target: DropTarget,
  ): DropActionResult;
  reorderSelection(direction: -1 | 1): boolean;
  undo(): void;
  redo(): void;
  quitApp(): void;
}

export function createEmptyPaneState(): PaneState {
  return {
    expanded: new Set<NodeId>(),
    selection: [],
    cursorId: null,
    anchorId: null,
    scrollTop: 0,
  };
}

export function createInitialViewState(): ViewState {
  return {
    activePane: "left",
    panes: { left: createEmptyPaneState(), right: createEmptyPaneState() },
  };
}

export function getPresentDocument(state: AppStoreState): DocumentState | null {
  return state.history?.present ?? null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function applyViewFocus(doc: DocumentState, view: ViewState, focus: ViewFocus): ViewState {
  const next = produce(view, (draft) => {
    if (focus.activePane) draft.activePane = focus.activePane;
    for (const paneId of ["left", "right"] as const) {
      const paneFocus = focus.panes[paneId];
      if (!paneFocus) continue; // unaffected pane keeps its current view state
      const pane = draft.panes[paneId];
      const expanded = new Set<NodeId>(pane.expanded);
      const expandAncestors = (id: NodeId) => {
        let parent = doc.nodes[id]?.parentId ?? null;
        while (parent && parent !== doc.rootId) {
          expanded.add(parent);
          parent = doc.nodes[parent]?.parentId ?? null;
        }
      };
      for (const id of paneFocus.selection) expandAncestors(id);
      if (paneFocus.cursorId) expandAncestors(paneFocus.cursorId);
      for (const id of paneFocus.restoreExpandedIds ?? []) {
        expanded.add(id);
        expandAncestors(id);
      }
      const reconciledExpanded = new Set<NodeId>();
      for (const id of expanded) {
        const node = doc.nodes[id];
        if (node && node.children.length > 0) reconciledExpanded.add(id);
      }
      const visible = getVisibleRows(doc, reconciledExpanded);
      const visibleSet = new Set(visible);
      pane.expanded.clear();
      for (const id of reconciledExpanded) pane.expanded.add(id);
      pane.selection = visible.filter((id) => paneFocus.selection.includes(id));
      const restoredCursor =
        paneFocus.cursorId && visibleSet.has(paneFocus.cursorId)
          ? paneFocus.cursorId
          : pane.selection[0] ?? null;
      pane.cursorId = restoredCursor;
      pane.anchorId = restoredCursor;
    }
  });
  return next;
}

function snapshotViewFocus(view: ViewState): ViewFocus {
  return {
    activePane: view.activePane,
    panes: {
      left: {
        selection: [...view.panes.left.selection],
        cursorId: view.panes.left.cursorId,
      },
      right: {
        selection: [...view.panes.right.selection],
        cursorId: view.panes.right.cursorId,
      },
    },
  };
}

function reconcileClipboard(
  doc: DocumentState,
  clipboard: ClipboardState,
): ClipboardState {
  if (clipboard.mode !== "cut") return clipboard;
  return isCutClipboardValid(doc, clipboard) ? clipboard : createClipboard();
}

function reconcileViewWithDoc(doc: DocumentState, view: ViewState): ViewState {
  return {
    activePane: view.activePane,
    panes: {
      left: reconcilePaneState(doc, view.panes.left, view.panes.left.expanded),
      right: reconcilePaneState(doc, view.panes.right, view.panes.right.expanded),
    },
  };
}

function deletedRowFallback(
  beforeVisible: readonly NodeId[],
  removedIds: ReadonlySet<NodeId>,
  id: NodeId | null,
): NodeId | null {
  if (id === null || !removedIds.has(id)) return id;
  const oldIndex = beforeVisible.indexOf(id);
  if (oldIndex >= 0) {
    for (let index = oldIndex + 1; index < beforeVisible.length; index += 1) {
      const candidate = beforeVisible[index];
      if (!removedIds.has(candidate)) return candidate;
    }
    for (let index = oldIndex - 1; index >= 0; index -= 1) {
      const candidate = beforeVisible[index];
      if (!removedIds.has(candidate)) return candidate;
    }
  }
  return beforeVisible.find((candidate) => !removedIds.has(candidate)) ?? null;
}

function reconcilePaneAfterDelete(
  beforeDoc: DocumentState,
  afterDoc: DocumentState,
  pane: PaneState,
  removedIds: ReadonlySet<NodeId>,
): PaneState {
  const beforeVisible = getVisibleRows(beforeDoc, pane.expanded);
  const expanded = new Set(
    [...pane.expanded].filter((id) => !removedIds.has(id)),
  );
  const selection = pane.selection.filter((id) => !removedIds.has(id));
  const cursorId = deletedRowFallback(beforeVisible, removedIds, pane.cursorId);
  const anchorId = deletedRowFallback(beforeVisible, removedIds, pane.anchorId);
  return reconcilePaneState(
    afterDoc,
    { ...pane, expanded, selection, cursorId, anchorId },
    expanded,
  );
}

export function createAppStore(provider: FileProvider) {
  applyPreferencesToDocument(DEFAULT_PREFERENCES);
  let statusCounter = 0;
  let openRequestSeq = 0;
  let actionGeneration = 0;
  const invalidateActionGeneration = () => {
    actionGeneration += 1;
  };
  const nextStatus = (text: string, kind: StatusMessage["kind"] = "info"): StatusMessage => {
    statusCounter += 1;
    invalidateActionGeneration();
    return { id: statusCounter, text, kind };
  };
  const contextTargetIsVisible = (
    state: AppStoreState,
    paneId: PaneId,
    targetId: NodeId,
  ): boolean => {
    const doc = state.history?.present;
    if (!doc || state.repair || !doc.nodes[targetId]) return false;
    return getVisibleRows(doc, state.view.panes[paneId].expanded).includes(targetId);
  };
  const activatePaneInView = (view: ViewState, paneId: PaneId): ViewState => ({
    ...view,
    activePane: paneId,
  });

  const store = createStore<AppStoreState>((set, get) => {
    const presentDoc = (): DocumentState | null => get().history?.present ?? null;

    let preferenceSaveChain: Promise<void> = Promise.resolve();
    let preferenceErrorStatusId: number | null = null;

    const persistPreferences = (preferences: Preferences): Promise<void> => {
      const raw = serializePreferences(preferences);
      preferenceSaveChain = preferenceSaveChain.then(async () => {
        try {
          await provider.savePreferences(raw);
          const current = get();
          const matchesErrorStatus =
            preferenceErrorStatusId !== null && current.status?.id === preferenceErrorStatusId;
          if (current.preferencesError !== null || matchesErrorStatus) {
            preferenceErrorStatusId = null;
            set({
              preferencesError: null,
              ...(matchesErrorStatus ? { status: null } : {}),
            });
          }
        } catch (error) {
          const message = `Could not save preferences: ${errorMessage(error)}`;
          const status = nextStatus(message, "error");
          preferenceErrorStatusId = status.id;
          set({ preferencesError: message, status });
        }
      });
      return preferenceSaveChain;
    };

    const showContextMenu = (
      paneId: PaneId,
      targetId: NodeId,
      position: { x: number; y: number } | null,
    ): boolean => {
      const state = get();
      const doc = state.history?.present;
      if (!doc || state.repair) return false;
      const node = doc.nodes[targetId];
      if (!node) return false;
      const visible = getVisibleRows(doc, state.view.panes[paneId].expanded);
      if (!visible.includes(targetId)) return false;
      set({
        contextMenu: {
          paneId,
          targetId,
          source: position ? "pointer" : "keyboard",
          position: position ? { ...position } : null,
        },
      });
      return true;
    };

    const failContextAction = (paneId: PaneId, message: string): false => {
      const state = get();
      set({
        contextMenu: null,
        view: activatePaneInView(state.view, paneId),
        focusTreeRequest: state.focusTreeRequest + 1,
        status: nextStatus(message, "error"),
      });
      return false;
    };

    const currentFileName = (state: AppStoreState): string => {
      const filePath = state.history?.present.filePath ?? state.repair?.filePath ?? null;
      if (!filePath) return "untitled";
      return filePath.split(/[\\/]/).pop() || filePath;
    };

    const hasUnsavedChanges = (state: AppStoreState): boolean => {
      if (state.repair) return state.repair.past.length > 0;
      return (
        isAppDirty(state) ||
        state.pendingEditorError !== null ||
        state.pendingEditorDraft !== null
      );
    };

    const performQuit = (): void => {
      invalidateActionGeneration();
      if (isWailsRuntime()) {
        quitApplication();
      } else {
        set({ status: nextStatus("Quit requested") });
      }
    };

    const performOpenFile = async (): Promise<void> => {
      invalidateActionGeneration();
      const requestId = (openRequestSeq += 1);
      try {
        const file = await provider.openFile();
        if (requestId !== openRequestSeq) return;
        if (!file) {
          set({ status: nextStatus("Open cancelled") });
          return;
        }
        applyOpenedFile(file);
      } catch (error) {
        if (requestId !== openRequestSeq) return;
        set({ status: nextStatus(`Open failed: ${errorMessage(error)}`, "error") });
      }
    };

    const resumePromptAfterSave = async (): Promise<void> => {
      const prompt = get().unsavedPrompt;
      if (!prompt) return;
      set({ unsavedPrompt: null });
      if (prompt.action === "open") {
        await performOpenFile();
      } else {
        performQuit();
      }
    };

    const applySavedResult = (
      intent: "save" | "saveAs",
      saved: SavedFile,
      format: SaveFormat,
    ): void => {
      const state = get();
      const history = state.history;
      if (!history) return;
      const nextHistory = markHistorySaved({
        ...history,
        present: {
          ...history.present,
          filePath: saved.path,
          fingerprint: saved.fingerprint,
          dirty: false,
        },
      });
      const baseMessage =
        intent === "saveAs"
          ? format === "linearized"
            ? `Saved linearized copy to ${saved.path}`
            : `Saved 2-space indented copy to ${saved.path}`
          : `Saved ${saved.path}`;
      const message = saved.warning
        ? `${baseMessage} — warning: ${saved.warning}`
        : baseMessage;
      set({
        history: nextHistory,
        saveConflict: null,
        status: nextStatus(message, saved.warning ? "warning" : "info"),
      });
    };

    const preparedSaveFailure = (prepared: ReturnType<typeof prepareSave>): string => {
      const issue = prepared.validation.errors[0];
      const finding = prepared.prescan?.findings[0];
      return issue
        ? `${issue.code}: ${issue.message}`
        : finding
          ? finding.message
          : "normalized candidate is invalid";
    };

    const repairStatusText = (validation: ValidationReport): string => {
      const count = validation.errors.length;
      return `Repair mode — ${count} error${count === 1 ? "" : "s"}`;
    };

    const finishRepairIfClean = (
      result: { raw: RawDocument; validation: ValidationReport },
      filePath: string | null,
      fingerprint: FileFingerprint,
      label: string,
    ): boolean => {
      invalidateActionGeneration();
      if (result.validation.errors.length > 0) return false;
      const document = projectToDocument(result.raw, { filePath, fingerprint });
      const history = createHistory(document);
      set({
        history,
        repair: null,
        view: createInitialViewState(),
        clipboard: createClipboard(),
        contextMenu: null,
        deletePrompt: null,
        pendingEditorError: null,
        focusFieldRequest: null,
        inspectorOpen: true,
        persistentStatus: null,
        focusTreeRequest: get().focusTreeRequest + 1,
        status: nextStatus(`Repair complete — ${label}`),
      });
      return true;
    };

    const updateRepairResult = (
      repair: RepairState,
      result: {
        raw: RawDocument;
        validation: ValidationReport;
        summary: string;
      },
      label: string,
      preferredOccId: OccId | null,
      statusText: string,
    ): void => {
      invalidateActionGeneration();
      if (
        finishRepairIfClean(result, repair.filePath, repair.fingerprint, "document ready for editing")
      ) {
        return;
      }
      const before: RepairSnapshot = {
        raw: repair.raw,
        validation: repair.validation,
      };
      const after: RepairSnapshot = {
        raw: result.raw,
        validation: result.validation,
      };
      const entry: RepairHistoryEntry = { label, before, after };
      let past = [...repair.past, entry];
      if (past.length > 100) past = past.slice(past.length - 100);
      const selectedOccId =
        repair.selectedOccId && result.raw.occurrences[repair.selectedOccId]
          ? repair.selectedOccId
          : preferredOccId && result.raw.occurrences[preferredOccId]
            ? preferredOccId
            : null;
      set({
        repair: {
          ...repair,
          raw: result.raw,
          validation: result.validation,
          selectedOccId,
          past,
          future: [],
        },
        persistentStatus: repairStatusText(result.validation),
        status: nextStatus(statusText),
      });
    };

    const applyOpenedFile = (file: OpenedFile): void => {
      invalidateActionGeneration();
      const result = loadPlacesBackup(file.content, {
        filePath: file.path,
        fingerprint: file.fingerprint,
      });
      if (result.status === "ok") {
        const history = createHistory(result.document);
        set({
          history,
          repair: null,
          view: createInitialViewState(),
          clipboard: createClipboard(),
          contextMenu: null,
          pendingEditorError: null,
          pendingEditorDraft: null,
          focusFieldRequest: null,
          unsavedPrompt: null,
          saveConflict: null,
          deletePrompt: null,
          inspectorOpen: true,
          persistentStatus: null,
          focusTreeRequest: get().focusTreeRequest + 1,
          status: nextStatus(`Opened ${file.path}`),
        });
        return;
      }
      if (result.status === "repair") {
        const count = result.validation.errors.length;
        const firstErrorOccId =
          result.validation.errors.find((issue) => issue.occId)?.occId ?? null;
        set({
          history: null,
          repair: {
            raw: result.raw,
            validation: result.validation,
            filePath: file.path,
            fingerprint: file.fingerprint,
            selectedOccId: firstErrorOccId,
            past: [],
            future: [],
          },
          view: createInitialViewState(),
          clipboard: createClipboard(),
          contextMenu: null,
          pendingEditorError: null,
          pendingEditorDraft: null,
          focusFieldRequest: null,
          unsavedPrompt: null,
          saveConflict: null,
          deletePrompt: null,
          inspectorOpen: true,
          persistentStatus: `Repair mode — ${count} error${count === 1 ? "" : "s"}`,
          focusTreeRequest: get().focusTreeRequest + 1,
          status: nextStatus(`Opened ${file.path} — repair mode`),
        });
        return;
      }
      set({
        status: nextStatus(`Could not open ${file.path}: ${result.error}`, "error"),
      });
    };

    const setCursorTo = (
      paneId: PaneId,
      rowId: NodeId,
      options: CursorMoveOptions = {},
    ): void => {
      const state = get();
      const doc = presentDoc();
      if (!doc) return;
      const paneState = state.view.panes[paneId];
      const visible = getVisibleRows(doc, paneState.expanded);
      if (!visible.includes(rowId)) return;

      let selection = paneState.selection;
      let anchorId = paneState.anchorId;

      if (options.extendSelection) {
        const anchor = anchorId ?? paneState.cursorId ?? rowId;
        const rangeSet = new Set(selectRange(visible, anchor, rowId));
        selection = visible.filter((id) => rangeSet.has(id));
        anchorId = anchor;
      } else if (!options.preserveSelection) {
        selection = [rowId];
        anchorId = rowId;
      }

      const nextView = produce(state.view, (draft) => {
        draft.activePane = paneId;
        const pane = draft.panes[paneId];
        pane.selection = [...selection];
        pane.cursorId = rowId;
        pane.anchorId = anchorId;
      });
      const reopenInspector = !options.preserveSelection && selection.length === 1;
      set({
        view: nextView,
        inspectorOpen: reopenInspector ? true : state.inspectorOpen,
        status: null,
      });
    };

    const commitDeletePlan = (plan: DeletePlan): boolean => {
      const state = get();
      const beforeDoc = presentDoc();
      if (
        !beforeDoc ||
        state.repair ||
        !state.history ||
        beforeDoc.validation.errors.length > 0
      ) {
        set({ deletePrompt: null });
        return false;
      }
      const env = createOperationEnv({
        now: () => Date.now() * 1000,
        nextId: beforeDoc.nextId,
      });
      const result = deleteNodes(beforeDoc, plan.topIds, env);
      if (!result.ok || !result.changed) {
        set({
          deletePrompt: null,
          status: nextStatus(
            `Delete failed: ${result.error ?? "Nothing to delete."}`,
            "error",
          ),
        });
        return false;
      }

      const nextDoc = result.state;
      const removedIds = new Set(result.removedIds ?? plan.removedIds);
      const viewBefore = snapshotViewFocus(state.view);
      for (const paneId of ["left", "right"] as const) {
        const paneFocus = viewBefore.panes[paneId];
        if (!paneFocus) continue;
        paneFocus.restoreExpandedIds = [...state.view.panes[paneId].expanded].filter(
          (id) => removedIds.has(id),
        );
      }
      const nextView: ViewState = {
        activePane: state.view.activePane,
        panes: {
          left: reconcilePaneAfterDelete(
            beforeDoc,
            nextDoc,
            state.view.panes.left,
            removedIds,
          ),
          right: reconcilePaneAfterDelete(
            beforeDoc,
            nextDoc,
            state.view.panes.right,
            removedIds,
          ),
        },
      };
      const viewAfter = snapshotViewFocus(nextView);
      const history = commitHistory(state.history, nextDoc, {
        label: "Delete",
        viewBefore,
        viewAfter,
      });
      const status = deleteStatusMessage(beforeDoc, plan, isMacPlatform());
      set({
        history,
        view: nextView,
        deletePrompt: null,
        clipboard: reconcileClipboard(nextDoc, state.clipboard),
        pendingEditorError:
          state.pendingEditorError && removedIds.has(state.pendingEditorError.nodeId)
            ? null
            : state.pendingEditorError,
        pendingEditorDraft:
          state.pendingEditorDraft && removedIds.has(state.pendingEditorDraft.nodeId)
            ? null
            : state.pendingEditorDraft,
        focusFieldRequest:
          state.focusFieldRequest && removedIds.has(state.focusFieldRequest.nodeId)
            ? null
            : state.focusFieldRequest,
        contextMenu:
          state.contextMenu && removedIds.has(state.contextMenu.targetId)
            ? null
            : state.contextMenu,
        focusTreeRequest: state.focusTreeRequest + 1,
        status: nextStatus(status.text, status.kind),
      });
      return true;
    };

    return {
      history: null,
      repair: null,
      view: createInitialViewState(),
      clipboard: createClipboard(),
      contextMenu: null,
      pendingEditorError: null,
      pendingEditorDraft: null,
      focusFieldRequest: null,
      unsavedPrompt: null,
      saveConflict: null,
      deletePrompt: null,
      aboutOpen: false,
      preferences: DEFAULT_PREFERENCES,
      preferencesOpen: false,
      preferencesLoaded: false,
      preferencesError: null,
      inspectorOpen: true,
      inspectorWidth: INSPECTOR_DEFAULT_WIDTH,
      splitRatio: 0.5,
      status: null,
      persistentStatus: null,
      focusTreeRequest: 0,
      focusTitleRequest: 0,

      setStatus(text, kind = "info") {
        set({ status: nextStatus(text, kind) });
      },

      clearStatus(id) {
        const current = get().status;
        if (!current) return;
        if (id === undefined || current.id === id) set({ status: null });
      },

      loadOpenedFile(file) {
        openRequestSeq += 1; // invalidate any in-flight provider open
        applyOpenedFile(file);
      },

      async openFile() {
        const state = get();
        if (hasUnsavedChanges(state)) {
          set({
            unsavedPrompt: {
              action: "open",
              fileName: currentFileName(state),
            },
          });
          return;
        }
        await performOpenFile();
      },

      async openStartup() {
        invalidateActionGeneration();
        const requestId = (openRequestSeq += 1);
        try {
          const file = await provider.openStartup();
          if (requestId !== openRequestSeq) return;
          if (file) applyOpenedFile(file);
        } catch (error) {
          if (requestId !== openRequestSeq) return;
          set({ status: nextStatus(`Open failed: ${errorMessage(error)}`, "error") });
        }
      },

      async saveDocument() {
        const state = get();
        const doc = state.history?.present ?? null;
        if (!doc || state.repair || !state.history) return false;
        if (state.pendingEditorError) {
          const pending = state.pendingEditorError;
          set({
            status: nextStatus(
              `Save blocked: fix invalid ${pending.field} (${pending.error})`,
              "error",
            ),
            focusFieldRequest: {
              nodeId: pending.nodeId,
              field: pending.field,
              nonce: (state.focusFieldRequest?.nonce ?? 0) + 1,
            },
          });
          return false;
        }
        if (doc.validation.errors.length > 0) {
          set({
            status: nextStatus(
              "Save is not available while validation errors exist.",
              "error",
            ),
          });
          return false;
        }
        if (!isAppDirty(state)) {
          return false;
        }
        if (!doc.filePath) {
          return get().saveAsCopy();
        }
        const format = state.preferences.save.format;
        const prepared = prepareSave(doc, format);
        if (!prepared.ok) {
          set({
            status: nextStatus(
              `Save blocked: ${preparedSaveFailure(prepared)}`,
              "error",
            ),
          });
          return false;
        }
        try {
          const response = await provider.saveDocument({
            path: doc.filePath,
            content: prepared.text,
            expectedFingerprint: doc.fingerprint,
            overwriteConfirmed: false,
            isSaveAs: false,
          });
          if (!response) {
            set({
              status: nextStatus("Save failed: no response from file service.", "error"),
            });
            return false;
          }
          if (response.conflict) {
            set({
              saveConflict: {
                kind:
                  response.conflict.kind === "target-exists"
                    ? "target-exists"
                    : "external-change",
                intent: "save",
                path: doc.filePath,
                message: response.conflict.message,
                pendingContent: prepared.text,
                expectedFingerprint: doc.fingerprint,
                isSaveAs: false,
                format,
                currentFingerprint: response.conflict.currentFingerprint ?? null,
              },
            });
            return false;
          }
          if (!response.saved) {
            set({
              status: nextStatus("Save failed: no response from file service.", "error"),
            });
            return false;
          }
          applySavedResult("save", response.saved, format);
          await resumePromptAfterSave();
          return true;
        } catch (error) {
          set({ status: nextStatus(`Save failed: ${errorMessage(error)}`, "error") });
          return false;
        }
      },

      async saveAsCopy() {
        const state = get();
        const doc = state.history?.present ?? null;
        if (!doc || state.repair || doc.validation.errors.length > 0) {
          set({
            status: nextStatus("Save As is not available for this document.", "error"),
          });
          return false;
        }
        if (state.pendingEditorError) {
          const pending = state.pendingEditorError;
          set({
            status: nextStatus(
              `Save As blocked: fix invalid ${pending.field} (${pending.error})`,
              "error",
            ),
            focusFieldRequest: {
              nodeId: pending.nodeId,
              field: pending.field,
              nonce: (state.focusFieldRequest?.nonce ?? 0) + 1,
            },
          });
          return false;
        }
        const format = state.preferences.save.format;
        const prepared = prepareSave(doc, format);
        if (!prepared.ok) {
          set({
            status: nextStatus(
              `Save As blocked: ${preparedSaveFailure(prepared)}`,
              "error",
            ),
          });
          return false;
        }
        try {
          const defaultName = doc.filePath
            ? doc.filePath.split(/[\\/]/).pop() || "bookmarks-copy.json"
            : "bookmarks-copy.json";
          const chosenPath = await provider.chooseSavePath(defaultName);
          if (!chosenPath) {
            set({ status: nextStatus("Save cancelled") });
            return false;
          }
          const sameAsCurrent = doc.filePath !== null && chosenPath === doc.filePath;
          const expectedFingerprint = sameAsCurrent ? doc.fingerprint : null;
          const response = await provider.saveDocument({
            path: chosenPath,
            content: prepared.text,
            expectedFingerprint,
            overwriteConfirmed: false,
            isSaveAs: true,
          });
          if (!response) {
            set({
              status: nextStatus(
                "Save failed: no response from file service.",
                "error",
              ),
            });
            return false;
          }
          if (response.conflict) {
            set({
              saveConflict: {
                kind:
                  response.conflict.kind === "target-exists"
                    ? "target-exists"
                    : "external-change",
                intent: "saveAs",
                path: chosenPath,
                message: response.conflict.message,
                pendingContent: prepared.text,
                expectedFingerprint,
                isSaveAs: true,
                format,
                currentFingerprint: response.conflict.currentFingerprint ?? null,
              },
            });
            return false;
          }
          if (!response.saved) {
            set({
              status: nextStatus(
                "Save failed: no response from file service.",
                "error",
              ),
            });
            return false;
          }
          applySavedResult("saveAs", response.saved, format);
          await resumePromptAfterSave();
          return true;
        } catch (error) {
          set({ status: nextStatus(`Save failed: ${errorMessage(error)}`, "error") });
          return false;
        }
      },

      async resolveUnsavedPrompt(choice) {
        const prompt = get().unsavedPrompt;
        if (!prompt) return;
        if (choice === "cancel") {
          set({ unsavedPrompt: null });
          return;
        }
        if (choice === "discard") {
          set({ unsavedPrompt: null });
          if (prompt.action === "open") await performOpenFile();
          else performQuit();
          return;
        }
        const state = get();
        if (state.repair || state.history?.present.validation.errors.length) {
          set({
            status: nextStatus(
              "Save is not available; discard changes or cancel.",
              "error",
            ),
          });
          return;
        }
        if (state.pendingEditorError) {
          const pending = state.pendingEditorError;
          set({
            status: nextStatus(
              `Save blocked: fix invalid ${pending.field} (${pending.error})`,
              "error",
            ),
            focusFieldRequest: {
              nodeId: pending.nodeId,
              field: pending.field,
              nonce: (state.focusFieldRequest?.nonce ?? 0) + 1,
            },
          });
          return;
        }
        if (!isAppDirty(state)) {
          set({ unsavedPrompt: null });
          if (prompt.action === "open") await performOpenFile();
          else performQuit();
          return;
        }
        await get().saveDocument();
      },

      async resolveSaveConflict(choice) {
        const conflict = get().saveConflict;
        if (!conflict) return;
        if (choice === "cancel") {
          set({ saveConflict: null });
          return;
        }
        if (choice === "reload") {
          if (conflict.kind !== "external-change") {
            set({ saveConflict: null });
            return;
          }
          try {
            const opened = await provider.openPath(conflict.path);
            if (!opened) {
              set({
                saveConflict: null,
                unsavedPrompt: null,
                status: nextStatus("Reload cancelled", "warning"),
              });
              return;
            }
            set({ saveConflict: null, unsavedPrompt: null });
            applyOpenedFile(opened);
          } catch (error) {
            set({
              saveConflict: null,
              status: nextStatus(`Reload failed: ${errorMessage(error)}`, "error"),
            });
          }
          return;
        }
        try {
          const response = await provider.saveDocument({
            path: conflict.path,
            content: conflict.pendingContent,
            expectedFingerprint: conflict.expectedFingerprint,
            overwriteConfirmed: true,
            isSaveAs: conflict.isSaveAs,
          });
          if (!response || !response.saved) {
            set({
              saveConflict: null,
              status: nextStatus(
                response?.conflict?.message ?? "Save failed: no response from file service.",
                "error",
              ),
            });
            return;
          }
          applySavedResult(conflict.intent, response.saved, conflict.format);
          await resumePromptAfterSave();
        } catch (error) {
          set({
            saveConflict: null,
            status: nextStatus(`Save failed: ${errorMessage(error)}`, "error"),
          });
        }
      },

      openAbout() {
        set({ aboutOpen: true });
      },

      closeAbout() {
        set({ aboutOpen: false });
      },

      async loadPreferences() {
        const fallback = parsePreferences(null).preferences;
        try {
          const raw = await provider.loadPreferences();
          const { preferences, warning } = parsePreferences(raw);
          applyPreferencesToDocument(preferences);
          set({
            preferences,
            preferencesLoaded: true,
            ...(warning
              ? {
                  status: nextStatus(
                    "Preferences could not be read; using defaults.",
                    "warning",
                  ),
                }
              : {}),
          });
        } catch {
          applyPreferencesToDocument(fallback);
          set({
            preferences: fallback,
            preferencesLoaded: true,
            status: nextStatus(
              "Preferences could not be read; using defaults.",
              "warning",
            ),
          });
        }
      },

      openPreferences() {
        set({ preferencesOpen: true });
      },

      closePreferences() {
        set({ preferencesOpen: false });
      },

      setFontSize(fontSize) {
        if (!isFontSizePreset(fontSize)) return Promise.resolve();
        const state = get();
        if (state.preferences.appearance.fontSize === fontSize) return Promise.resolve();
        const preferences: Preferences = {
          ...state.preferences,
          appearance: { ...state.preferences.appearance, fontSize },
        };
        applyPreferencesToDocument(preferences);
        set({ preferences });
        return persistPreferences(preferences);
      },

      setTheme(theme) {
        if (!isThemePreference(theme)) return Promise.resolve();
        const state = get();
        if (state.preferences.appearance.theme === theme) return Promise.resolve();
        const preferences: Preferences = {
          ...state.preferences,
          appearance: { ...state.preferences.appearance, theme },
        };
        applyPreferencesToDocument(preferences);
        set({ preferences });
        return persistPreferences(preferences);
      },

      setSaveFormat(format) {
        if (!isSaveFormat(format)) return Promise.resolve();
        const state = get();
        if (state.preferences.save.format === format) return Promise.resolve();
        const preferences: Preferences = {
          ...state.preferences,
          save: { format },
        };
        set({ preferences });
        return persistPreferences(preferences);
      },

      setInspectorOpen(open) {
        set({ inspectorOpen: open });
      },

      setInspectorWidth(width) {
        if (!Number.isFinite(width)) return;
        set({
          inspectorWidth: Math.min(
            INSPECTOR_MAX_WIDTH,
            Math.max(INSPECTOR_MIN_WIDTH, Math.round(width)),
          ),
        });
      },

      setSplitRatio(ratio) {
        if (!Number.isFinite(ratio)) return;
        set({ splitRatio: Math.min(0.85, Math.max(0.15, ratio)) });
      },

      setPaneScrollTop(paneId, scrollTop) {
        const state = get();
        const pane = state.view.panes[paneId];
        if (pane.scrollTop === scrollTop) return;
        const nextView = produce(state.view, (draft) => {
          draft.panes[paneId].scrollTop = scrollTop;
        });
        set({ view: nextView });
      },

      selectRow(paneId, rowId, modifiers = {}) {
        const state = get();
        const doc = presentDoc();
        if (!doc) return;
        const paneState = state.view.panes[paneId];
        const visible = getVisibleRows(doc, paneState.expanded);
        if (!visible.includes(rowId)) return;

        let selection: NodeId[];
        let anchorId = paneState.anchorId;
        if (modifiers.range) {
          const anchor = anchorId ?? rowId;
          const rangeSet = new Set(selectRange(visible, anchor, rowId));
          selection = visible.filter((id) => rangeSet.has(id));
          anchorId = anchor;
        } else if (modifiers.toggle) {
          const toggled = new Set(toggleSelection(paneState.selection, rowId));
          selection = visible.filter((id) => toggled.has(id));
        } else {
          selection = [rowId];
          anchorId = rowId;
        }
        selection = visible.filter((id) => selection.includes(id));

        const nextView = produce(state.view, (draft) => {
          draft.activePane = paneId;
          const pane = draft.panes[paneId];
          pane.selection = [...selection];
          pane.cursorId = rowId;
          pane.anchorId = anchorId;
        });
        set({
          view: nextView,
          inspectorOpen: selection.length === 1 ? true : state.inspectorOpen,
          status: null,
        });
      },

      activatePane(paneId) {
        const state = get();
        if (state.view.activePane === paneId) return;
        const nextView = produce(state.view, (draft) => {
          draft.activePane = paneId;
        });
        set({ view: nextView, status: null });
      },

      toggleActivePane() {
        const state = get();
        const nextPane: PaneId = state.view.activePane === "left" ? "right" : "left";
        const nextView = produce(state.view, (draft) => {
          draft.activePane = nextPane;
        });
        set({
          view: nextView,
          focusTreeRequest: state.focusTreeRequest + 1,
          status: null,
        });
      },

      toggleExpanded(paneId, rowId) {
        const state = get();
        const doc = presentDoc();
        if (!doc) return;
        const node = doc.nodes[rowId];
        if (!node || node.children.length === 0) return;
        const pane = state.view.panes[paneId];
        const wasExpanded = pane.expanded.has(rowId);
        const expandedAfter = new Set(pane.expanded);
        if (wasExpanded) expandedAfter.delete(rowId);
        else expandedAfter.add(rowId);

        let nextPane: PaneState = { ...pane, expanded: expandedAfter };
        if (wasExpanded) {
          nextPane = reconcileCollapse(doc, nextPane, rowId, expandedAfter);
        }

        const nextView = produce(state.view, (draft) => {
          const draftPane = draft.panes[paneId];
          draftPane.expanded.clear();
          for (const id of expandedAfter) draftPane.expanded.add(id);
          draftPane.selection = [...nextPane.selection];
          draftPane.cursorId = nextPane.cursorId;
          draftPane.anchorId = nextPane.anchorId;
        });
        set({ view: nextView, status: null });
      },

      treeEnter(paneId) {
        const state = get();
        const doc = presentDoc();
        if (!doc) return;
        const cursorId = state.view.panes[paneId].cursorId;
        if (!cursorId) return;
        const node = doc.nodes[cursorId];
        if (!node) return;
        if (node.children.length > 0) get().toggleExpanded(paneId, cursorId);
      },

      treeRight(paneId) {
        const state = get();
        const doc = presentDoc();
        if (!doc) return;
        const pane = state.view.panes[paneId];
        const cursorId = pane.cursorId;
        if (!cursorId) return;
        const node = doc.nodes[cursorId];
        if (!node || node.children.length === 0) return;
        if (!pane.expanded.has(cursorId)) {
          get().toggleExpanded(paneId, cursorId);
        } else {
          setCursorTo(paneId, node.children[0], { preserveSelection: true });
        }
      },

      treeLeft(paneId) {
        const state = get();
        const doc = presentDoc();
        if (!doc) return;
        const pane = state.view.panes[paneId];
        const cursorId = pane.cursorId;
        if (!cursorId) return;
        const node = doc.nodes[cursorId];
        if (!node) return;
        if (node.children.length > 0 && pane.expanded.has(cursorId)) {
          get().toggleExpanded(paneId, cursorId);
          return;
        }
        const parentId = node.parentId;
        if (!parentId || parentId === doc.rootId) return;
        const visible = getVisibleRows(doc, pane.expanded);
        if (visible.includes(parentId)) {
          setCursorTo(paneId, parentId, { preserveSelection: true });
        }
      },

      moveCursor(paneId, movement, options = {}) {
        const state = get();
        const doc = presentDoc();
        if (!doc) return;
        const pane = state.view.panes[paneId];
        const visible = getVisibleRows(doc, pane.expanded);
        if (visible.length === 0) return;
        const currentIndex =
          pane.cursorId !== null ? visible.indexOf(pane.cursorId) : -1;
        const base = currentIndex >= 0 ? currentIndex : 0;
        let nextIndex = base;
        switch (movement) {
          case "up":
            nextIndex = currentIndex >= 0 ? Math.max(0, base - 1) : 0;
            break;
          case "down":
            nextIndex = currentIndex >= 0 ? Math.min(visible.length - 1, base + 1) : 0;
            break;
          case "home":
            nextIndex = 0;
            break;
          case "end":
            nextIndex = visible.length - 1;
            break;
          case "pageUp":
            nextIndex = Math.max(0, base - 10);
            break;
          case "pageDown":
            nextIndex = Math.min(visible.length - 1, base + 10);
            break;
          default:
            nextIndex = base;
        }
        setCursorTo(paneId, visible[nextIndex], options);
      },

      toggleCursorSelection(paneId) {
        const state = get();
        const doc = presentDoc();
        if (!doc) return;
        const pane = state.view.panes[paneId];
        const cursorId = pane.cursorId;
        if (!cursorId) return;
        const visible = getVisibleRows(doc, pane.expanded);
        if (!visible.includes(cursorId)) return;
        const toggled = new Set(toggleSelection(pane.selection, cursorId));
        const selection = visible.filter((id) => toggled.has(id));
        const nextView = produce(state.view, (draft) => {
          draft.activePane = paneId;
          draft.panes[paneId].selection = selection;
          draft.panes[paneId].anchorId = pane.anchorId ?? cursorId;
        });
        set({
          view: nextView,
          inspectorOpen: selection.length === 1 ? true : state.inspectorOpen,
          status: null,
        });
      },

      selectAllVisible(paneId) {
        const state = get();
        const doc = presentDoc();
        if (!doc) return;
        const pane = state.view.panes[paneId];
        const visible = getVisibleRows(doc, pane.expanded);
        const selectable = visible.filter((id) => Boolean(doc.nodes[id]));
        const cursorId =
          pane.cursorId !== null && selectable.includes(pane.cursorId)
            ? pane.cursorId
            : selectable[0] ?? null;
        const anchorId = cursorId;
        const nextView = produce(state.view, (draft) => {
          draft.activePane = paneId;
          draft.panes[paneId].selection = [...selectable];
          draft.panes[paneId].cursorId = cursorId;
          draft.panes[paneId].anchorId = anchorId;
        });
        set({
          view: nextView,
          inspectorOpen: selectable.length === 1 ? true : state.inspectorOpen,
          status: null,
        });
      },

      clearSelection(paneId) {
        const state = get();
        if (!presentDoc()) return;
        const pane = state.view.panes[paneId];
        const nextView = produce(state.view, (draft) => {
          draft.activePane = paneId;
          draft.panes[paneId].selection = [];
          draft.panes[paneId].anchorId = pane.cursorId;
        });
        set({ view: nextView, status: null });
      },

      focusTitleField() {
        const state = get();
        const doc = presentDoc();
        if (!doc) return;
        const targets = getCommandTargets(doc, state.view.panes[state.view.activePane]);
        if (!targets.editNodeId) return;
        set({
          inspectorOpen: true,
          focusTitleRequest: state.focusTitleRequest + 1,
        });
      },

      prepareDragSelection(paneId, rowId, wasSelected, beforeSelection) {
        const state = get();
        const doc = presentDoc();
        if (!doc) return [];
        const pane = state.view.panes[paneId];
        const visible = getVisibleRows(doc, pane.expanded);
        if (!visible.includes(rowId)) return [];
        const payload = wasSelected
          ? payloadSelection(doc, beforeSelection)
          : payloadSelection(doc, [rowId]);
        if (payload.length === 0) return [];
        const visibleSet = new Set(visible);
        let selection: NodeId[];
        let anchorId = pane.anchorId;
        if (wasSelected) {
          const beforeSet = new Set(beforeSelection);
          selection = visible.filter((id) => beforeSet.has(id));
        } else {
          selection = [rowId];
          anchorId = rowId;
        }
        selection = selection.filter((id) => visibleSet.has(id));
        const nextView = produce(state.view, (draft) => {
          draft.activePane = paneId;
          const draftPane = draft.panes[paneId];
          draftPane.selection = selection;
          draftPane.cursorId = rowId;
          draftPane.anchorId = anchorId;
        });
        set({
          view: nextView,
          inspectorOpen: selection.length === 1 ? true : state.inspectorOpen,
          status: null,
        });
        return payload;
      },

      cutSelection() {
        const state = get();
        const doc = presentDoc();
        if (!doc || state.repair) return false;
        const pane = state.view.panes[state.view.activePane];
        const clipboard = buildCutClipboard(doc, pane.selection);
        if (clipboard.mode !== "cut") {
          set({ status: nextStatus("Select one or more items to cut.") });
          return false;
        }
        const count = clipboard.entries.length;
        set({
          clipboard,
          status: nextStatus(`Cut ${count} item${count === 1 ? "" : "s"}`),
        });
        return true;
      },

      copySelection() {
        const state = get();
        const doc = presentDoc();
        if (!doc || state.repair) return false;
        const pane = state.view.panes[state.view.activePane];
        const clipboard = buildCopyClipboard(doc, pane.selection);
        if (clipboard.mode !== "copy") {
          set({ status: nextStatus("Select one or more items to copy.") });
          return false;
        }
        const count = clipboard.sourceIds.length;
        set({
          clipboard,
          status: nextStatus(`Copied ${count} item${count === 1 ? "" : "s"}`),
        });
        return true;
      },

      pasteClipboard() {
        const state = get();
        const doc = presentDoc();
        if (!doc || state.repair) return false;
        const activePane = state.view.activePane;
        const pane = state.view.panes[activePane];
        if (state.clipboard.mode === null) {
          set({ status: nextStatus("Clipboard is empty.", "error") });
          return false;
        }
        const env = createOperationEnv({
          now: () => Date.now() * 1000,
          nextId: doc.nextId,
        });
        const result = pasteFromClipboard(
          doc,
          state.clipboard,
          { cursorId: pane.cursorId },
          env,
        );
        if (!result.ok) {
          const reason = result.error ?? "invalid paste target";
          set({
            clipboard: reconcileClipboard(doc, result.clipboard),
            status: nextStatus(`Paste failed: ${reason}`, "error"),
          });
          return false;
        }
        if (!result.changed) {
          set({
            clipboard: reconcileClipboard(doc, result.clipboard),
            status: nextStatus("No change"),
          });
          return false;
        }
        const nextDoc = result.state;
        const insertedIds = result.insertedIds ?? [];
        const parentId =
          result.destinationParentId ??
          resolvePasteTarget(doc, pane.cursorId) ??
          doc.rootId;
        const beforeFocus = snapshotViewFocus(state.view);
        const otherPane: PaneId = activePane === "left" ? "right" : "left";
        const nextPanes = { ...state.view.panes };
        nextPanes[activePane] = selectInsertedInPane(
          nextDoc,
          state.view.panes[activePane],
          parentId,
          insertedIds,
        );
        nextPanes[otherPane] = reconcilePaneState(
          nextDoc,
          state.view.panes[otherPane],
          state.view.panes[otherPane].expanded,
        );
        const nextView: ViewState = { activePane, panes: nextPanes };
        const afterFocus = snapshotViewFocus(nextView);
        const history = state.history
          ? commitHistory(state.history, nextDoc, {
              label: "Paste",
              viewBefore: beforeFocus,
              viewAfter: afterFocus,
            })
          : null;
        const count = insertedIds.length;
        const message = `Pasted ${count} item${count === 1 ? "" : "s"}`;
        set({
          history,
          view: nextView,
          clipboard: reconcileClipboard(nextDoc, result.clipboard),
          inspectorOpen: insertedIds.length === 1 ? true : state.inspectorOpen,
          status: nextStatus(message),
        });
        return true;
      },

      deleteSelection() {
        const state = get();
        const doc = presentDoc();
        if (
          !doc ||
          state.repair ||
          !state.history ||
          doc.validation.errors.length > 0
        ) {
          return false;
        }
        const pane = state.view.panes[state.view.activePane];
        const targetIds = resolveDeleteTargets(doc, pane);
        if (targetIds.length === 0) return false;
        const result = planDelete(doc, targetIds);
        if (!result.ok) {
          set({ status: nextStatus(`Delete failed: ${result.error}`, "error") });
          return false;
        }
        if (result.removedCount >= DELETE_CONFIRM_THRESHOLD) {
          set({
            deletePrompt: {
              topIds: [...result.topIds],
              displayedPlan: result,
            },
          });
          return true;
        }
        return commitDeletePlan(result);
      },

      confirmDeletePrompt() {
        const state = get();
        const prompt = state.deletePrompt;
        const doc = presentDoc();
        if (
          !prompt ||
          !doc ||
          state.repair ||
          !state.history ||
          doc.validation.errors.length > 0
        ) {
          set({ deletePrompt: null });
          return false;
        }
        const result = planDelete(doc, prompt.topIds);
        if (!result.ok) {
          set({
            deletePrompt: null,
            status: nextStatus(`Delete failed: ${result.error}`, "error"),
          });
          return false;
        }
        return commitDeletePlan(result);
      },

      cancelDeletePrompt() {
        if (get().deletePrompt) set({ deletePrompt: null });
      },

      editNodeField(nodeId, field, value) {
        const state = get();
        const doc = presentDoc();
        if (!doc || state.repair || !state.history) {
          return { ok: false, changed: false, error: "No editable document is open." };
        }
        const env = createOperationEnv({
          now: () => Date.now() * 1000,
          nextId: doc.nextId,
        });
        const patch: NodeEditPatch =
          field === "title"
            ? { title: value as string }
            : field === "uri"
              ? { uri: value as string }
              : { tags: value === undefined ? null : (value as string | string[] | null) };
        const result = editNodeOperation(doc, nodeId, patch, env);
        if (!result.ok) {
          return {
            ok: false,
            changed: false,
            error: result.error ?? "Edit rejected.",
          };
        }
        const warning =
          result.warnings && result.warnings.length > 0
            ? result.warnings.join(" ")
            : undefined;
        if (!result.changed) {
          set({
            pendingEditorError:
              state.pendingEditorError &&
              state.pendingEditorError.nodeId === nodeId &&
              state.pendingEditorError.field === field
                ? null
                : state.pendingEditorError,
          });
          return { ok: true, changed: false, noOp: true, warning };
        }
        const beforeFocus = snapshotViewFocus(state.view);
        const history = commitHistory(state.history, result.state, {
          label:
            field === "title"
              ? "Edit title"
              : field === "uri"
                ? "Edit URI"
                : "Edit tags",
          viewBefore: beforeFocus,
          viewAfter: beforeFocus,
        });
        set({
          history,
          clipboard: reconcileClipboard(result.state, state.clipboard),
          pendingEditorError: null,
          pendingEditorDraft:
            state.pendingEditorDraft &&
            state.pendingEditorDraft.nodeId === nodeId &&
            state.pendingEditorDraft.field === field
              ? null
              : state.pendingEditorDraft,
          status: nextStatus(
            warning ? `Updated ${field} — warning: ${warning}` : `Updated ${field}`,
            warning ? "warning" : "info",
          ),
        });
        return { ok: true, changed: true, warning };
      },

      setPendingEditorError(error) {
        const current = get().pendingEditorError;
        if (
          error === null
            ? current === null
            : current &&
              current.nodeId === error.nodeId &&
              current.field === error.field &&
              current.error === error.error
        ) {
          return;
        }
        set({ pendingEditorError: error });
      },

      setPendingEditorDraft(draft) {
        const current = get().pendingEditorDraft;
        if (
          draft === null
            ? current === null
            : current &&
              current.nodeId === draft.nodeId &&
              current.field === draft.field
        ) {
          return;
        }
        set({ pendingEditorDraft: draft });
      },

      focusPendingEditorError() {
        const pending = get().pendingEditorError;
        if (!pending) return;
        set({
          status: nextStatus(
            `Save blocked: fix invalid ${pending.field} (${pending.error})`,
            "error",
          ),
          focusFieldRequest: {
            nodeId: pending.nodeId,
            field: pending.field,
            nonce: (get().focusFieldRequest?.nonce ?? 0) + 1,
          },
        });
      },

      selectRepairOccurrence(occId) {
        const repair = get().repair;
        if (!repair) return;
        const nextOccId = occId && repair.raw.occurrences[occId] ? occId : null;
        if (repair.selectedOccId === nextOccId) return;
        set({ repair: { ...repair, selectedOccId: nextOccId } });
      },

      applyRepairOffer(offerId) {
        const state = get();
        const repair = state.repair;
        if (!repair) return false;
        const offer = repair.validation.repairOffers.find((item) => item.id === offerId);
        if (!offer) {
          set({ status: nextStatus("Repair action is no longer available.", "error") });
          return false;
        }
        const env = createOperationEnv({
          now: () => Date.now() * 1000,
          nextId: nextIdFromRaw(repair.raw),
        });
        try {
          const result = applyRepair(repair.raw, offer, env);
          updateRepairResult(
            repair,
            result,
            offer.label,
            offer.occId ?? null,
            `Repair applied: ${result.summary}`,
          );
          return true;
        } catch (error) {
          set({
            status: nextStatus(`Repair failed: ${errorMessage(error)}`, "error"),
          });
          return false;
        }
      },

      editRawField(occId, field, value) {
        const state = get();
        const repair = state.repair;
        if (!repair) {
          return { ok: false, changed: false, error: "No repair document is open." };
        }
        const view = describeRawOccurrenceForInspector(repair.raw, occId);
        if (!view) {
          return { ok: false, changed: false, error: "Occurrence not found." };
        }
        const check = validateFieldEdit(view.kind, field, value, {
          isBuiltinRoot: view.isBuiltinRoot,
          isReadOnly: view.isReadOnly,
          isOpaque: view.kind === "opaque",
        });
        if (!check.ok) {
          return {
            ok: false,
            changed: false,
            error: check.error ?? "Invalid field value.",
          };
        }
        const currentValue = getRawOccurrenceFieldValue(repair.raw, occId, field);
        if (currentValue === check.normalized) {
          return { ok: true, changed: false, noOp: true, warning: check.warning };
        }
        try {
          const result = applyRawFieldEdit(
            repair.raw,
            occId,
            field,
            check.normalized,
          );
          updateRepairResult(
            repair,
            result,
            `Edit ${field}`,
            occId,
            `Updated ${field}`,
          );
          return { ok: true, changed: true, warning: check.warning };
        } catch (error) {
          return { ok: false, changed: false, error: errorMessage(error) };
        }
      },

      openContextMenu(paneId, targetId, position = null) {
        return showContextMenu(paneId, targetId, position ?? null);
      },

      openContextMenuForCursor() {
        const state = get();
        const doc = state.history?.present;
        if (!doc || state.repair) return false;
        const paneId = state.view.activePane;
        const cursorId = state.view.panes[paneId].cursorId;
        if (!cursorId) return false;
        return showContextMenu(paneId, cursorId, null);
      },

      closeContextMenu() {
        if (!get().contextMenu) return;
        set({ contextMenu: null });
      },

      async openInFirefox(paneId, targetId) {
        const state = get();
        const doc = presentDoc();
        if (!doc || state.repair) {
          return failContextAction(paneId, "Open in Firefox failed: no editable document is open.");
        }
        if (!contextTargetIsVisible(state, paneId, targetId)) {
          return failContextAction(
            paneId,
            "Open in Firefox failed: context menu target is no longer visible.",
          );
        }
        const reason = getOpenInFirefoxError(
          doc,
          targetId,
          state.pendingEditorDraft,
          state.pendingEditorError,
        );
        if (reason) {
          return failContextAction(paneId, `Open in Firefox failed: ${reason}`);
        }
        const node = doc.nodes[targetId];
        const uri = node.raw.uri;
        if (typeof uri !== "string") {
          return failContextAction(paneId, "Open in Firefox failed: bookmark URI is missing.");
        }
        const title = getDisplayName(node) || "(untitled)";
        const pendingStatus = nextStatus(`Opening "${title}" in Firefox…`);
        const generation = actionGeneration;
        const pendingStatusId = pendingStatus.id;
        set({
          contextMenu: null,
          view: activatePaneInView(state.view, paneId),
          focusTreeRequest: state.focusTreeRequest + 1,
          status: pendingStatus,
        });
        const isCurrentRequest = () =>
          actionGeneration === generation && get().status?.id === pendingStatusId;
        try {
          await provider.openInFirefox(uri);
          if (isCurrentRequest()) {
            set({ status: nextStatus(`Firefox launch requested for "${title}"`) });
          }
          return true;
        } catch (error) {
          if (isCurrentRequest()) {
            set({
              status: nextStatus(`Open in Firefox failed: ${errorMessage(error)}`, "error"),
            });
          }
          return false;
        }
      },

      addFolderInside(paneId, targetId) {
        const state = get();
        const doc = presentDoc();
        if (!doc || state.repair || !state.history) {
          return failContextAction(paneId, "Add folder failed: no editable document is open.");
        }
        if (!contextTargetIsVisible(state, paneId, targetId)) {
          return failContextAction(
            paneId,
            "Add folder failed: context menu target is no longer visible.",
          );
        }
        const env = createOperationEnv({
          now: () => Date.now() * 1000,
          nextId: doc.nextId,
        });
        const result = insertFolderInside(doc, targetId, env);
        if (!result.ok) {
          return failContextAction(
            paneId,
            `Add folder failed: ${result.error ?? "rejected"}`,
          );
        }
        const insertedIds = result.insertedIds ?? [];
        const parentId = result.destinationParentId ?? targetId;
        if (insertedIds.length !== 1 || !parentId) {
          return failContextAction(paneId, "Add folder failed: invalid operation result.");
        }

        const nextDoc = result.state;
        const beforeFocus = snapshotViewFocus(state.view);
        const otherPane: PaneId = paneId === "left" ? "right" : "left";
        const nextPanes = { ...state.view.panes };
        nextPanes[paneId] = selectInsertedInPane(
          nextDoc,
          state.view.panes[paneId],
          parentId,
          insertedIds,
        );
        nextPanes[otherPane] = reconcilePaneState(
          nextDoc,
          state.view.panes[otherPane],
          state.view.panes[otherPane].expanded,
        );
        const nextView: ViewState = { activePane: paneId, panes: nextPanes };
        const afterFocus = snapshotViewFocus(nextView);
        const history = commitHistory(state.history, nextDoc, {
          label: "Add folder",
          viewBefore: beforeFocus,
          viewAfter: afterFocus,
        });
        const target = doc.nodes[targetId];
        const label = getDisplayName(target) || "(untitled)";
        const undoShortcut = isMacPlatform() ? "Cmd+Z" : "Ctrl+Z";
        set({
          history,
          view: nextView,
          clipboard: reconcileClipboard(nextDoc, state.clipboard),
          contextMenu: null,
          pendingEditorError: null,
          pendingEditorDraft: null,
          focusFieldRequest: null,
          inspectorOpen: true,
          focusTreeRequest: state.focusTreeRequest + 1,
          status: nextStatus(`Added folder inside "${label}" — ${undoShortcut} to undo`),
        });
        return true;
      },

      addSeparatorBelow(paneId, targetId) {
        const state = get();
        const doc = presentDoc();
        if (!doc || state.repair || !state.history) {
          return failContextAction(paneId, "Add separator failed: no editable document is open.");
        }
        if (!contextTargetIsVisible(state, paneId, targetId)) {
          return failContextAction(
            paneId,
            "Add separator failed: context menu target is no longer visible.",
          );
        }
        const env = createOperationEnv({
          now: () => Date.now() * 1000,
          nextId: doc.nextId,
        });
        const result = insertSeparatorBelow(doc, targetId, env);
        if (!result.ok) {
          return failContextAction(
            paneId,
            `Add separator failed: ${result.error ?? "rejected"}`,
          );
        }
        const insertedIds = result.insertedIds ?? [];
        const parentId = result.destinationParentId ?? doc.nodes[targetId].parentId;
        if (insertedIds.length !== 1 || !parentId) {
          return failContextAction(paneId, "Add separator failed: invalid operation result.");
        }

        const nextDoc = result.state;
        const beforeFocus = snapshotViewFocus(state.view);
        const otherPane: PaneId = paneId === "left" ? "right" : "left";
        const nextPanes = { ...state.view.panes };
        nextPanes[paneId] = selectInsertedInPane(
          nextDoc,
          state.view.panes[paneId],
          parentId,
          insertedIds,
        );
        nextPanes[otherPane] = reconcilePaneState(
          nextDoc,
          state.view.panes[otherPane],
          state.view.panes[otherPane].expanded,
        );
        const nextView: ViewState = { activePane: paneId, panes: nextPanes };
        const afterFocus = snapshotViewFocus(nextView);
        const history = commitHistory(state.history, nextDoc, {
          label: "Add separator",
          viewBefore: beforeFocus,
          viewAfter: afterFocus,
        });
        const target = doc.nodes[targetId];
        const label =
          target.kind === "separator"
            ? "Separator"
            : getDisplayName(target) || "(untitled)";
        const undoShortcut = isMacPlatform() ? "Cmd+Z" : "Ctrl+Z";
        set({
          history,
          view: nextView,
          clipboard: reconcileClipboard(nextDoc, state.clipboard),
          contextMenu: null,
          inspectorOpen: true,
          focusTreeRequest: state.focusTreeRequest + 1,
          status: nextStatus(`Added separator below "${label}" — ${undoShortcut} to undo`),
        });
        return true;
      },

      sortFolder(folderId, paneId) {
        const state = get();
        const doc = presentDoc();
        const targetPane = paneId ?? state.contextMenu?.paneId ?? state.view.activePane;
        if (!doc || state.repair || !state.history) {
          return failContextAction(targetPane, "Sort failed: no editable document is open.");
        }
        if (!contextTargetIsVisible(state, targetPane, folderId)) {
          return failContextAction(
            targetPane,
            "Sort failed: context menu target is no longer visible.",
          );
        }
        const env = createOperationEnv({
          now: () => Date.now() * 1000,
          nextId: doc.nextId,
        });
        const result = sortFolderOperation(
          doc,
          folderId,
          env,
          createTitleComparator(),
        );
        if (!result.ok) {
          return failContextAction(
            targetPane,
            `Sort failed: ${result.error ?? "rejected"}`,
          );
        }
        if (!result.changed) {
          set({
            contextMenu: null,
            view: activatePaneInView(state.view, targetPane),
            focusTreeRequest: state.focusTreeRequest + 1,
            status: nextStatus("Already sorted"),
          });
          return false;
        }
        const nextDoc = result.state;
        const beforeFocus = snapshotViewFocus(state.view);
        const nextView: ViewState = {
          activePane: targetPane,
          panes: {
            left: reconcilePaneState(
              nextDoc,
              state.view.panes.left,
              state.view.panes.left.expanded,
            ),
            right: reconcilePaneState(
              nextDoc,
              state.view.panes.right,
              state.view.panes.right.expanded,
            ),
          },
        };
        const afterFocus = snapshotViewFocus(nextView);
        const history = commitHistory(state.history, nextDoc, {
          label: "Sort",
          viewBefore: beforeFocus,
          viewAfter: afterFocus,
        });
        set({
          history,
          view: nextView,
          clipboard: reconcileClipboard(nextDoc, state.clipboard),
          contextMenu: null,
          focusTreeRequest: state.focusTreeRequest + 1,
          status: nextStatus(describeSortMessage(nextDoc, folderId)),
        });
        return true;
      },

      dropNodes(mode, payloadIds, sourcePane, targetPane, target) {
        const state = get();
        const doc = presentDoc();
        if (!doc || state.repair) {
          return { ok: false, changed: false, error: "No editable document is open." };
        }
        const env = createOperationEnv({
          now: () => Date.now() * 1000,
          nextId: doc.nextId,
        });
        const result = applyDrop(doc, mode, payloadIds, target, env);
        if (!result.ok) {
          const reason = result.error ?? "Invalid drop target.";
          set({ status: nextStatus(`Drop rejected: ${reason}`, "error") });
          return { ok: false, changed: false, error: reason };
        }
        if (!result.changed) {
          set({ status: nextStatus("No change") });
          return { ok: true, changed: false, noOp: true };
        }
        const nextDoc = result.state;
        const beforeFocus = snapshotViewFocus(state.view);
        const insertedIds = result.insertedIds ?? [];
        const parentId =
          result.destinationParentId ??
          (target.zone === "into"
            ? target.targetId
            : doc.nodes[target.targetId]?.parentId ?? doc.rootId);
        const nextPanes = { ...state.view.panes };
        nextPanes[targetPane] = selectInsertedInPane(
          nextDoc,
          state.view.panes[targetPane],
          parentId,
          insertedIds,
        );
        if (mode === "move" && sourcePane !== targetPane) {
          const movedSet = new Set(insertedIds);
          const source = state.view.panes[sourcePane];
          const selection = source.selection.filter((id) => !movedSet.has(id));
          const cursorId =
            source.cursorId && movedSet.has(source.cursorId) ? null : source.cursorId;
          const anchorId =
            source.anchorId && movedSet.has(source.anchorId) ? null : source.anchorId;
          nextPanes[sourcePane] = reconcilePaneState(
            nextDoc,
            { ...source, selection, cursorId, anchorId },
            source.expanded,
          );
        }
        const nextView: ViewState = { activePane: targetPane, panes: nextPanes };
        const afterFocus = snapshotViewFocus(nextView);
        const label = mode === "copy" ? "Copy" : "Move";
        const history = state.history
          ? commitHistory(state.history, nextDoc, {
              label,
              viewBefore: beforeFocus,
              viewAfter: afterFocus,
            })
          : null;
        const count = insertedIds.length;
        const message = `${mode === "copy" ? "Copied" : "Moved"} ${count} item${count === 1 ? "" : "s"}`;
        set({
          history,
          view: nextView,
          clipboard: reconcileClipboard(nextDoc, state.clipboard),
          focusTreeRequest: state.focusTreeRequest + 1,
          inspectorOpen: insertedIds.length === 1 ? true : state.inspectorOpen,
          status: nextStatus(message),
        });
        return { ok: true, changed: true, message };
      },

      reorderSelection(direction) {
        const state = get();
        const doc = presentDoc();
        if (!doc || state.repair) return false;
        const paneId = state.view.activePane;
        const pane = state.view.panes[paneId];
        const payload = payloadSelection(doc, pane.selection);
        if (payload.length === 0) {
          set({ status: nextStatus("Select one or more rows to reorder.") });
          return false;
        }
        const parentIds = new Set(payload.map((id) => doc.nodes[id]?.parentId ?? null));
        if (parentIds.size !== 1 || parentIds.has(null)) {
          set({ status: nextStatus("Select rows in the same folder to reorder.") });
          return false;
        }
        const parentId = [...parentIds][0] as NodeId;
        const parent = doc.nodes[parentId];
        if (
          !parent ||
          parent.kind !== "folder" ||
          parentId === doc.rootId ||
          isExtraRootSubtree(doc, parentId)
        ) {
          set({ status: nextStatus("Select rows in the same folder to reorder.") });
          return false;
        }
        const selectedSet = new Set(payload);
        const ordered = parent.children.filter((id) => selectedSet.has(id));
        if (ordered.length === 0) return false;
        const baseChildren = parent.children.filter((id) => !selectedSet.has(id));
        let insertIndex: number;
        if (direction < 0) {
          const firstIndex = parent.children.indexOf(ordered[0]);
          if (firstIndex <= 0) {
            set({ status: nextStatus("Already at the top of the folder.") });
            return false;
          }
          const previous = parent.children[firstIndex - 1];
          const previousBaseIndex = baseChildren.indexOf(previous);
          if (previousBaseIndex < 0) return false;
          insertIndex = previousBaseIndex;
        } else {
          const lastIndex = parent.children.indexOf(ordered[ordered.length - 1]);
          if (lastIndex >= parent.children.length - 1) {
            set({ status: nextStatus("Already at the bottom of the folder.") });
            return false;
          }
          const next = parent.children[lastIndex + 1];
          const nextBaseIndex = baseChildren.indexOf(next);
          if (nextBaseIndex < 0) return false;
          insertIndex = nextBaseIndex + 1;
        }
        const env = createOperationEnv({
          now: () => Date.now() * 1000,
          nextId: doc.nextId,
        });
        const result = moveNodes(doc, ordered, parentId, insertIndex, env);
        if (!result.ok) {
          set({ status: nextStatus(`Reorder failed: ${result.error ?? "rejected"}`, "error") });
          return false;
        }
        if (!result.changed) {
          set({
            status: nextStatus(
              direction < 0
                ? "Already at the top of the folder."
                : "Already at the bottom of the folder.",
            ),
          });
          return false;
        }
        const nextDoc = result.state;
        const beforeFocus = snapshotViewFocus(state.view);
        const nextView: ViewState = {
          activePane: state.view.activePane,
          panes: {
            left: reconcilePaneState(nextDoc, state.view.panes.left, state.view.panes.left.expanded),
            right: reconcilePaneState(nextDoc, state.view.panes.right, state.view.panes.right.expanded),
          },
        };
        const afterFocus = snapshotViewFocus(nextView);
        const history = state.history
          ? commitHistory(state.history, nextDoc, {
              label: direction < 0 ? "Reorder up" : "Reorder down",
              viewBefore: beforeFocus,
              viewAfter: afterFocus,
            })
          : null;
        const count = ordered.length;
        set({
          history,
          view: nextView,
          clipboard: reconcileClipboard(nextDoc, state.clipboard),
          status: nextStatus(
            `Moved ${count} item${count === 1 ? "" : "s"} ${direction < 0 ? "up" : "down"}`,
          ),
        });
        return true;
      },

      undo() {
        const state = get();
        if (state.repair) {
          const repair = state.repair;
          const entry = repair.past[repair.past.length - 1];
          if (!entry) return;
          const past = repair.past.slice(0, -1);
          const future = [entry, ...repair.future];
          const selectedOccId =
            repair.selectedOccId && entry.before.raw.occurrences[repair.selectedOccId]
              ? repair.selectedOccId
              : null;
          set({
            repair: {
              ...repair,
              raw: entry.before.raw,
              validation: entry.before.validation,
              selectedOccId,
              past,
              future,
            },
            persistentStatus: repairStatusText(entry.before.validation),
            status: nextStatus(`Undo: ${entry.label}`),
          });
          return;
        }
        if (!state.history) return;
        const result = undoHistory(state.history);
        if (!result.entry) return;
        const doc = result.history.present;
        const focusedView = result.view
          ? applyViewFocus(doc, state.view, result.view)
          : state.view;
        const nextView = reconcileViewWithDoc(doc, focusedView);
        set({
          history: result.history,
          view: nextView,
          clipboard: reconcileClipboard(doc, state.clipboard),
          pendingEditorError: null,
          status: nextStatus(`Undo: ${result.entry.label}`),
        });
      },

      redo() {
        const state = get();
        if (state.repair) {
          const repair = state.repair;
          const entry = repair.future[0];
          if (!entry) return;
          const future = repair.future.slice(1);
          const past = [...repair.past, entry];
          const selectedOccId =
            repair.selectedOccId && entry.after.raw.occurrences[repair.selectedOccId]
              ? repair.selectedOccId
              : null;
          set({
            repair: {
              ...repair,
              raw: entry.after.raw,
              validation: entry.after.validation,
              selectedOccId,
              past,
              future,
            },
            persistentStatus: repairStatusText(entry.after.validation),
            status: nextStatus(`Redo: ${entry.label}`),
          });
          return;
        }
        if (!state.history) return;
        const result = redoHistory(state.history);
        if (!result.entry) return;
        const doc = result.history.present;
        const focusedView = result.view
          ? applyViewFocus(doc, state.view, result.view)
          : state.view;
        const nextView = reconcileViewWithDoc(doc, focusedView);
        set({
          history: result.history,
          view: nextView,
          clipboard: reconcileClipboard(doc, state.clipboard),
          pendingEditorError: null,
          status: nextStatus(`Redo: ${result.entry.label}`),
        });
      },

      quitApp() {
        const state = get();
        if (hasUnsavedChanges(state)) {
          set({
            unsavedPrompt: {
              action: "quit",
              fileName: currentFileName(state),
            },
          });
          return;
        }
        performQuit();
      },
    };
  });

  store.subscribe((state, previous) => {
    if (!state.contextMenu) return;
    const documentChanged =
      state.history?.present !== previous.history?.present || state.repair !== previous.repair;
    const viewChanged = state.view !== previous.view;
    if (documentChanged || viewChanged) {
      store.getState().closeContextMenu();
    }
  });
  return store;
}

export type AppStore = ReturnType<typeof createAppStore>;

export function isAppDirty(state: AppStoreState): boolean {
  return state.history ? state.history.revision !== state.history.savedRevision : false;
}

export function hasValidationErrors(state: AppStoreState): boolean {
  if (state.repair) return state.repair.validation.errors.length > 0;
  return (state.history?.present.validation.errors.length ?? 0) > 0;
}
