/**
 * Shared document model and validation types (plan §4, §7, §11).
 */

export type NodeId = string;
export type Kind = "bookmark" | "folder" | "separator" | "opaque";

export interface FileFingerprint {
  size: number;
  mtime: string;
  sha256: string;
}

export type ValidationSeverity = "error" | "warning";

export interface ValidationIssue {
  id: string;
  severity: ValidationSeverity;
  code: string;
  message: string;
  /** JSON Pointer to the offending value or object. */
  path: string;
  occId?: string;
  field?: string;
  context?: Record<string, unknown>;
}

export type RepairKind =
  | "synthesize-missing-guid"
  | "synthesize-missing-id"
  | "regenerate-duplicate-guid"
  | "regenerate-duplicate-id"
  | "fix-type-code"
  | "set-root-marker"
  | "omit-empty-children"
  | "reorder-children-by-index"
  | "reindex-children-by-array-order"
  | "canonicalize-tags"
  | "remove-malformed-child-entry"
  | "remove-invalid-children";

export interface RepairOffer {
  id: string;
  kind: RepairKind;
  label: string;
  description: string;
  /** Short statement of what changes when the user applies this repair. */
  changeSummary: string;
  occId?: string;
  path?: string;
  field?: string;
  params?: Record<string, unknown>;
}

export interface ValidationReport {
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  /** Occurrences whose type is unknown/missing (opaque, read-only). */
  opaqueOccIds: string[];
  repairOffers: RepairOffer[];
}

export interface DocNode {
  id: NodeId;
  kind: Kind;
  parentId: NodeId | null;
  children: NodeId[];
  /** All original non-children fields, preserving unknown fields and property order. */
  raw: Record<string, unknown>;
}

export interface DocumentState {
  rootId: NodeId;
  nodes: Record<NodeId, DocNode>;
  nextId: number;
  dirty: boolean;
  filePath: string | null;
  fingerprint: FileFingerprint;
  validation: ValidationReport;
  repairMode: boolean;
}

export interface PaneState {
  expanded: Set<NodeId>;
  selection: NodeId[];
  cursorId: NodeId | null;
  anchorId: NodeId | null;
  scrollTop: number;
}

export interface ViewState {
  activePane: "left" | "right";
  panes: { left: PaneState; right: PaneState };
}

export interface OperationEnv {
  /** Microseconds since Unix epoch: Date.now() * 1000 in production. */
  now(): number;
  newGuid(taken?: ReadonlySet<string>): string;
  allocId(): number;
}

export interface OperationResult {
  state: DocumentState;
  ok: boolean;
  changed: boolean;
  noOp?: boolean;
  error?: string;
  warnings?: string[];
  insertedIds?: NodeId[];
  removedIds?: NodeId[];
  destinationParentId?: NodeId;
}
