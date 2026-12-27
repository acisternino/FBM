/**
 * Undo/redo history (plan §4, §7): immutable document snapshots, saved
 * revision marker, before/after selection+cursor views, max depth 100.
 * `nextId` is a high-water mark outside history and never rewinds on undo/redo.
 */
import type {
  DocumentState,
  DocNode,
  NodeId,
  ValidationReport,
} from "./types";

export interface PaneFocus {
  selection: NodeId[];
  cursorId: NodeId | null;
  /** Narrow expansion restoration for operations such as delete; never a full expanded-set snapshot. */
  restoreExpandedIds?: NodeId[];
}

export interface ViewFocus {
  activePane?: "left" | "right";
  /** Only panes modified by the command need to be included. */
  panes: {
    left?: PaneFocus;
    right?: PaneFocus;
  };
}

interface DocumentSnapshot {
  rootId: NodeId;
  nodes: Record<NodeId, DocNode>;
  nextId: number;
  validation: ValidationReport;
}

export interface HistoryEntry {
  label: string;
  before: DocumentSnapshot;
  after: DocumentSnapshot;
  beforeRevision: number;
  afterRevision: number;
  viewBefore?: ViewFocus;
  viewAfter?: ViewFocus;
}

export interface HistoryState {
  present: DocumentState;
  past: HistoryEntry[];
  future: HistoryEntry[];
  revision: number;
  revisionCounter: number;
  savedRevision: number;
  maxDepth: number;
}

export interface HistoryCommitOptions {
  label?: string;
  viewBefore?: ViewFocus;
  viewAfter?: ViewFocus;
}

export interface HistoryStepResult {
  history: HistoryState;
  view?: ViewFocus;
  entry?: HistoryEntry;
}

function snapshotOf(doc: DocumentState): DocumentSnapshot {
  return {
    rootId: doc.rootId,
    nodes: doc.nodes,
    nextId: doc.nextId,
    validation: doc.validation,
  };
}

function restorePresent(
  current: DocumentState,
  snapshot: DocumentSnapshot,
  revision: number,
  savedRevision: number,
): DocumentState {
  return {
    ...current,
    rootId: snapshot.rootId,
    nodes: snapshot.nodes,
    validation: snapshot.validation,
    nextId: Math.max(current.nextId, snapshot.nextId),
    dirty: revision !== savedRevision,
  };
}

export function createHistory(doc: DocumentState, maxDepth = 100): HistoryState {
  return {
    present: { ...doc, dirty: false },
    past: [],
    future: [],
    revision: 0,
    revisionCounter: 0,
    savedRevision: 0,
    maxDepth: Math.max(1, maxDepth),
  };
}

export function commitHistory(
  history: HistoryState,
  nextDoc: DocumentState,
  options: HistoryCommitOptions = {},
): HistoryState {
  if (nextDoc === history.present) return history;
  const newRevision = history.revisionCounter + 1;
  const before = snapshotOf(history.present);
  const after = snapshotOf(nextDoc);
  const entry: HistoryEntry = {
    label: options.label ?? "Edit",
    before,
    after,
    beforeRevision: history.revision,
    afterRevision: newRevision,
    viewBefore: options.viewBefore,
    viewAfter: options.viewAfter,
  };
  let past = [...history.past, entry];
  if (past.length > history.maxDepth) {
    past = past.slice(past.length - history.maxDepth);
  }
  const present: DocumentState = {
    ...nextDoc,
    nextId: Math.max(nextDoc.nextId, history.present.nextId),
    dirty: newRevision !== history.savedRevision,
  };
  return {
    ...history,
    present,
    past,
    future: [],
    revision: newRevision,
    revisionCounter: newRevision,
  };
}

export function undoHistory(history: HistoryState): HistoryStepResult {
  if (history.past.length === 0) return { history };
  const entry = history.past[history.past.length - 1];
  const past = history.past.slice(0, -1);
  const future = [entry, ...history.future];
  const present = restorePresent(
    history.present,
    entry.before,
    entry.beforeRevision,
    history.savedRevision,
  );
  return {
    history: {
      ...history,
      present,
      past,
      future,
      revision: entry.beforeRevision,
    },
    view: entry.viewBefore,
    entry,
  };
}

export function redoHistory(history: HistoryState): HistoryStepResult {
  if (history.future.length === 0) return { history };
  const entry = history.future[0];
  const future = history.future.slice(1);
  const past = [...history.past, entry];
  const present = restorePresent(
    history.present,
    entry.after,
    entry.afterRevision,
    history.savedRevision,
  );
  return {
    history: {
      ...history,
      present,
      past,
      future,
      revision: entry.afterRevision,
    },
    view: entry.viewAfter,
    entry,
  };
}

export function markHistorySaved(history: HistoryState): HistoryState {
  return {
    ...history,
    savedRevision: history.revision,
    present: { ...history.present, dirty: false },
  };
}

export function isHistoryDirty(history: HistoryState): boolean {
  return history.revision !== history.savedRevision;
}

export function canUndo(history: HistoryState): boolean {
  return history.past.length > 0;
}

export function canRedo(history: HistoryState): boolean {
  return history.future.length > 0;
}
