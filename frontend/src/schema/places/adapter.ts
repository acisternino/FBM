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
import { friendlyLabelForMarker, getKindFromObject } from "./kinds";
import { isRecord, setOwn } from "./safe";
import { isCompressedBackup, parseRaw, RawParseError, type RawDocument } from "./raw";
import { validateRaw } from "./validate";
import { formatPrescanFindings, prescanJson, type PrescanResult } from "./prescan";
import { maxNumericIdFromRaw } from "./identity";

export { parseRaw, getOccurrence, isCompressedBackup } from "./raw";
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
  getFieldDescriptors,
  validateFieldEdit,
  canonicalizeTagList,
  parseTagCsv,
  isValidUri,
  isValidGuid,
  type FieldDescriptor,
  type FieldEditValidation,
} from "./fields";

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
  validation?: ValidationReport;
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
  const validation = meta.validation ?? validateRaw(raw);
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

/** Adapter getDisplayName hook: friendly labels for built-in roots. */
export function getDisplayName(rawOrNode: Record<string, unknown> | DocNode): string {
  const raw =
    "raw" in rawOrNode && isRecord((rawOrNode as DocNode).raw)
      ? (rawOrNode as DocNode).raw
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
  if (isCompressedBackup(text)) {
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

  const validation = meta.validation ?? validateRaw(raw);
  if (validation.errors.length > 0) {
    return { status: "repair", raw, validation };
  }
  return {
    status: "ok",
    raw,
    validation,
    document: projectToDocument(raw, { ...meta, validation }),
  };
}
