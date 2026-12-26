/**
 * Places schema adapter boundary (plan §3, §4, §11).
 * This is the only layer that knows the Firefox Places JSON shape.
 */
import type {
  DocumentState,
  DocNode,
  FileFingerprint,
  Kind,
  NodeId,
  ValidationReport,
} from "../../model/types";
import { friendlyLabelForMarker, getKindFromObject, isBuiltinRootObject } from "./kinds";
import { hasOwn, isRecord, setOwn } from "./safe";
import {
  isCompressedBackup,
  isCompressedBackupPath,
  parseRaw,
  RawParseError,
  type RawDocument,
} from "./raw";
import { validateRaw } from "./validate";
import { formatPrescanFindings, prescanJson, type PrescanResult } from "./prescan";
import { maxNumericIdFromRaw } from "./identity";
import {
  getFieldDescriptors,
  KNOWN_FIELD_SET,
  type FieldDescriptor,
} from "./fields";

export { parseRaw, getOccurrence } from "./raw";
export type { OccId, RawChildSlot, RawDocument, RawOccurrence } from "./raw";
export { validateRaw } from "./validate";
export { prescanJson, formatPrescanFindings } from "./prescan";
export { applyRepair, applyRawFieldEdit } from "./repair";
export {
  buildNormalizedCandidate,
  serializeCandidate,
  serializeDocument,
  prepareSave,
  normalizeContainer,
  type SavePreparation,
} from "./serialize";
export { rewritePlaceUri, rewriteCopiedReferences } from "./references";
export {
  newGuid,
  createIdAllocator,
  regenerateIdentity,
  createOperationEnv,
  maxNumericIdFromRaw,
  nextIdFromRaw,
  type IdentityTakers,
  type OperationEnvOptions,
} from "./identity";
export {
  touch,
  touchNodeRaw,
  getFieldDescriptors,
  validateFieldEdit,
  canonicalizeTagList,
  parseTagCsv,
  isValidUri,
  isValidGuid,
  withRawField,
  withoutRawField,
  GUID_RE,
  KNOWN_FIELD_SET,
  type FieldDescriptor,
  type FieldEditValidation,
} from "./fields";
export {
  BUILTIN_FOLDER_ROOTS,
  BUILTIN_GUID_TO_MARKER,
  BUILTIN_MARKER_TO_GUID,
  BUILTIN_MARKER_TO_LABEL,
  DOCUMENT_ROOT_GUID,
  getKindFromObject,
  isBuiltinFolderGuid,
  isBuiltinFolderObject,
  isBuiltinGuid,
  isBuiltinMarker,
  isBuiltinRootObject,
} from "./kinds";
export { cloneJsonValue, hasOwn, isRecord, setOwn } from "./safe";
export { friendlyLabelForMarker, isCompressedBackup, isCompressedBackupPath };
export {
  MAX_DOCUMENT_DEPTH,
  MAX_JSON_NESTING,
  SOFT_DEPTH_WARNING,
  SOFT_NODE_COUNT_WARNING,
} from "./limits";

export class ProjectionError extends Error {
  readonly report: ValidationReport;
  constructor(report: ValidationReport) {
    super(`Cannot project document with ${report.errors.length} validation error(s).`);
    this.name = "ProjectionError";
    this.report = report;
  }
}

export interface ProjectionMeta {
  filePath?: string | null;
  fingerprint?: FileFingerprint;
  dirty?: boolean;
}

function copyRawWithoutChildren(object: Record<string, unknown>): Record<string, unknown> {
  const raw: Record<string, unknown> = {};
  for (const key of Object.keys(object)) {
    if (key === "children") continue;
    setOwn(raw, key, object[key]);
  }
  return raw;
}

/**
 * Projects a zero-error RawDocument into the normalized guid-keyed editing
 * model (plan §4). Throws ProjectionError if error-severity issues exist.
 */
export function projectToDocument(raw: RawDocument, meta: ProjectionMeta = {}): DocumentState {
  const validation = validateRaw(raw);
  if (validation.errors.length > 0) {
    throw new ProjectionError(validation);
  }

  const rootOcc = raw.occurrences[raw.rootOccId];
  const rootId = rootOcc.object.guid as NodeId;
  const nodes: Record<NodeId, DocNode> = {};

  for (const occId of raw.order) {
    const occ = raw.occurrences[occId];
    const object = occ.object;
    const id = object.guid as NodeId;
    const parentId =
      occ.parentOccId !== null
        ? (raw.occurrences[occ.parentOccId].object.guid as NodeId)
        : null;
    const children = occ.childOccIds.map(
      (childOccId) => raw.occurrences[childOccId].object.guid as NodeId,
    );
    const node: DocNode = {
      id,
      kind: getKindFromObject(object),
      parentId,
      children,
      raw: copyRawWithoutChildren(object),
    };
    setOwn(nodes, id, node);
  }

  return {
    rootId,
    nodes,
    nextId: maxNumericIdFromRaw(raw) + 1,
    dirty: meta.dirty ?? false,
    filePath: meta.filePath ?? null,
    fingerprint: meta.fingerprint ?? { size: 0, mtime: "", sha256: "" },
    validation,
    repairMode: false,
  };
}

/** Adapter getKind hook. */
export function getKind(raw: Record<string, unknown>): Kind {
  return getKindFromObject(raw);
}

function isDocNodeLike(value: unknown): value is DocNode {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.kind === "string" &&
    Array.isArray(value.children) &&
    isRecord(value.raw) &&
    (value.parentId === null || typeof value.parentId === "string")
  );
}

/** Adapter getDisplayName hook: friendly labels for built-in roots only. */
export function getDisplayName(rawOrNode: DocNode | Record<string, unknown>): string {
  const raw = isDocNodeLike(rawOrNode)
    ? rawOrNode.raw
    : (rawOrNode as Record<string, unknown>);
  const friendly = friendlyLabelForMarker(raw.root);
  if (friendly) return friendly;
  if (typeof raw.title === "string") return raw.title;
  return "";
}

/** Adapter getChildren hook. */
export function getChildren(doc: DocumentState, nodeId: NodeId): NodeId[] {
  return doc.nodes[nodeId]?.children ?? [];
}

/** Adapter title hook used by folder sorting (missing/non-string => ""). */
export function getNodeTitle(node: DocNode | undefined): string {
  const title = node?.raw.title;
  return typeof title === "string" ? title : "";
}

export function getEditableFieldValue(node: DocNode, field: "title" | "uri" | "tags"): unknown {
  return hasOwn(node.raw, field) ? node.raw[field] : undefined;
}

export function getNumericId(node: DocNode): number | null {
  const id = node.raw.id;
  return typeof id === "number" && Number.isSafeInteger(id) && id >= 1 ? id : null;
}

/** Adapter allocId hook: returns a monotonic high-water allocator. */
export function allocId(start: number): () => number {
  let next = Number.isSafeInteger(start) && start >= 1 ? start : 1;
  return () => {
    const id = next;
    next += 1;
    return id;
  };
}

export function validateCandidate(candidate: Record<string, unknown>): ValidationReport {
  return validateRaw(parseRaw(candidate));
}

export interface LoadPlacesOk {
  status: "ok";
  raw: RawDocument;
  validation: ValidationReport;
  document: DocumentState;
}

export interface LoadPlacesRepair {
  status: "repair";
  raw: RawDocument;
  validation: ValidationReport;
}

export interface LoadPlacesError {
  status: "not-loadable";
  stage: "compressed" | "prescan" | "parse" | "top-level";
  error: string;
  prescan?: PrescanResult;
}

export type LoadPlacesResult = LoadPlacesOk | LoadPlacesRepair | LoadPlacesError;

/**
 * Full load pipeline for raw Places text: compressed detection -> raw-text
 * pre-scan (fail closed) -> JSON.parse -> occurrence tree -> validation ->
 * projection or repair mode.
 */
export function loadPlacesBackup(text: string, meta: ProjectionMeta = {}): LoadPlacesResult {
  if (isCompressedBackup(text) || isCompressedBackupPath(meta.filePath)) {
    return {
      status: "not-loadable",
      stage: "compressed",
      error: "Compressed Firefox backup not supported; export/uncompress first.",
    };
  }

  const prescan = prescanJson(text);
  if (!prescan.ok) {
    return {
      status: "not-loadable",
      stage: "prescan",
      error: formatPrescanFindings(prescan),
      prescan,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      status: "not-loadable",
      stage: "parse",
      error: error instanceof Error ? error.message : String(error),
    };
  }
  if (!isRecord(parsed)) {
    return {
      status: "not-loadable",
      stage: "top-level",
      error: "Top-level JSON value is not an object.",
    };
  }

  let raw: RawDocument;
  try {
    raw = parseRaw(parsed);
  } catch (error) {
    if (error instanceof RawParseError) {
      return { status: "not-loadable", stage: "top-level", error: error.message };
    }
    throw error;
  }

  const validation = validateRaw(raw);
  if (validation.errors.length > 0) {
    return { status: "repair", raw, validation };
  }
  return {
    status: "ok",
    raw,
    validation,
    document: projectToDocument(raw, meta),
  };
}


export interface InspectorNodeView {
  kindLabel: string;
  isBuiltinRoot: boolean;
  titleLabel: string;
  titleValue: string;
  titleNote?: string;
  uri?: { value: string; note?: string };
  tags?: { value: string };
  added: { local: string; raw: string };
  modified: { local: string; raw: string };
  showRoot: boolean;
  rootLabel?: string;
  emptyFolder: boolean;
  advanced: { guid: string; id: string; index: string };
  extras: Array<{ key: string; value: unknown }>;
}

function formatMicros(value: unknown): { local: string; raw: string } {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { local: String(value ?? "—"), raw: String(value ?? "missing") };
  }
  const date = new Date(value / 1000);
  const local = Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
  return { local, raw: `${value} µs` };
}

function inspectorKindLabel(kind: Kind): string {
  if (kind === "bookmark") return "Bookmark";
  if (kind === "folder") return "Folder";
  if (kind === "separator") return "Separator";
  return "Unknown (read-only)";
}

/** Adapter projection of Places-specific inspection fields for the shell UI. */
export function describeNodeForInspector(node: DocNode): InspectorNodeView {
  const raw = node.raw;
  const descriptors: FieldDescriptor[] = getFieldDescriptors(node.kind, raw);
  const titleDescriptor = descriptors.find((d) => d.key === "title");
  const uriDescriptor = descriptors.find((d) => d.key === "uri");
  const friendly = friendlyLabelForMarker(raw.root);
  const isBuiltinRoot = isBuiltinRootObject(raw);
  const displayName = getDisplayName(node);
  const titleValue =
    isBuiltinRoot && friendly !== undefined
      ? displayName
      : typeof raw.title === "string"
        ? raw.title
        : "";
  const extras: Array<{ key: string; value: unknown }> = [];
  if (node.kind === "bookmark" && hasOwn(raw, "iconUri")) {
    extras.push({ key: "iconUri", value: raw.iconUri });
  }
  for (const key of Object.keys(raw)) {
    if (!KNOWN_FIELD_SET.has(key)) extras.push({ key, value: raw[key] });
  }
  return {
    kindLabel: inspectorKindLabel(node.kind),
    isBuiltinRoot,
    titleLabel: titleDescriptor?.label ?? "Title",
    titleValue,
    titleNote:
      titleDescriptor?.note ??
      (node.kind === "separator"
        ? "Separator titles are read-only and must be empty."
        : undefined),
    uri:
      node.kind === "bookmark"
        ? {
            value: typeof raw.uri === "string" ? raw.uri : "",
            note: uriDescriptor?.note,
          }
        : undefined,
    tags:
      node.kind === "bookmark"
        ? { value: typeof raw.tags === "string" ? raw.tags : "" }
        : undefined,
    added: formatMicros(raw.dateAdded),
    modified: formatMicros(raw.lastModified),
    showRoot: isBuiltinRoot,
    rootLabel: isBuiltinRoot ? friendly ?? getDisplayName(node) : undefined,
    emptyFolder: node.kind === "folder" && node.children.length === 0,
    advanced: {
      guid: String(raw.guid ?? ""),
      id: String(raw.id ?? ""),
      index: String(raw.index ?? ""),
    },
    extras,
  };
}
