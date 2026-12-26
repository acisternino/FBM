/**
 * RawDocument occurrence tree (plan §4, §11): every JSON object occurrence
 * along `children` gets its own synthetic OccId, independent of its guid.
 * Original objects and child arrays are kept as-is.
 */
import { hasOwn, isRecord, joinJsonPointer } from "./safe";

export type OccId = string;

export interface RawChildSlot {
  /** Position in the original `children` array. */
  slot: number;
  /** Original entry value (preserved even if not an object). */
  value: unknown;
  /** Occurrence id for object entries; null for malformed non-object entries. */
  occId: OccId | null;
  path: string;
  issue?: string;
}

export interface RawOccurrence {
  occId: OccId;
  object: Record<string, unknown>;
  parentOccId: OccId | null;
  parentSlot: number | null;
  path: string;
  depth: number;
  /** Slots of an array-valued `children` property. */
  children: RawChildSlot[];
  /** Object child occurrences in array order. */
  childOccIds: OccId[];
  /** Set when `children` exists but is not an array. */
  childrenIssue?: string;
}

export interface RawDocument {
  rootOccId: OccId;
  root: Record<string, unknown>;
  occurrences: Record<OccId, RawOccurrence>;
  /** Pre-order occurrence ids (occ-0 is the root). */
  order: OccId[];
  nodeCount: number;
}

export class RawParseError extends Error {
  readonly code: "TOP_LEVEL_NOT_OBJECT";
  constructor(message: string) {
    super(message);
    this.name = "RawParseError";
    this.code = "TOP_LEVEL_NOT_OBJECT";
  }
}

/**
 * Iterative occurrence-tree parser (no recursion, so hostile nesting cannot
 * overflow the call stack). Occurrences are created in pre-order.
 */
export function parseRaw(parsed: unknown): RawDocument {
  if (!isRecord(parsed)) {
    throw new RawParseError("Top-level JSON value is not an object.");
  }

  const occurrences: Record<OccId, RawOccurrence> = {};
  const order: OccId[] = [];
  let nextOccurrence = 0;

  interface Frame {
    occ: RawOccurrence;
    entries: unknown[];
    index: number;
  }

  const stack: Frame[] = [];

  const createOccurrence = (
    object: Record<string, unknown>,
    parentOccId: OccId | null,
    parentSlot: number | null,
    path: string,
    depth: number,
  ): RawOccurrence => {
    const occId = `occ-${nextOccurrence}`;
    nextOccurrence += 1;
    const occurrence: RawOccurrence = {
      occId,
      object,
      parentOccId,
      parentSlot,
      path,
      depth,
      children: [],
      childOccIds: [],
    };
    occurrences[occId] = occurrence;
    order.push(occId);
    return occurrence;
  };

  const prepareChildren = (occ: RawOccurrence, object: Record<string, unknown>): void => {
    if (!hasOwn(object, "children")) return;
    const rawChildren = object.children;
    if (!Array.isArray(rawChildren)) {
      occ.childrenIssue = "children is not an array";
      return;
    }
    if (rawChildren.length > 0) {
      stack.push({ occ, entries: rawChildren, index: 0 });
    }
  };

  const rootOccurrence = createOccurrence(parsed, null, null, "", 0);
  prepareChildren(rootOccurrence, parsed);

  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    if (frame.index >= frame.entries.length) {
      stack.pop();
      continue;
    }
    const slotIndex = frame.index;
    frame.index += 1;
    const entry = frame.entries[slotIndex];
    const slotPath = joinJsonPointer(
      joinJsonPointer(frame.occ.path, "children"),
      String(slotIndex),
    );
    if (isRecord(entry)) {
      const childOccurrence = createOccurrence(
        entry,
        frame.occ.occId,
        slotIndex,
        slotPath,
        frame.occ.depth + 1,
      );
      frame.occ.children.push({
        slot: slotIndex,
        value: entry,
        occId: childOccurrence.occId,
        path: slotPath,
      });
      frame.occ.childOccIds.push(childOccurrence.occId);
      prepareChildren(childOccurrence, entry);
    } else {
      frame.occ.children.push({
        slot: slotIndex,
        value: entry,
        occId: null,
        path: slotPath,
        issue: "Child entry is not an object",
      });
    }
  }

  return {
    rootOccId: rootOccurrence.occId,
    root: parsed,
    occurrences,
    order,
    nodeCount: order.length,
  };
}

/** Detects `.jsonlz4` filenames case-insensitively (D11). */
export function isCompressedBackupPath(filePath: string | null | undefined): boolean {
  return typeof filePath === "string" && /\.jsonlz4$/i.test(filePath);
}

/** Detects Firefox compressed backup magic (mozLz40\0) without decompressing. */
export function isCompressedBackup(content: string | Uint8Array): boolean {
  const magic = [0x6d, 0x6f, 0x7a, 0x4c, 0x7a, 0x34, 0x30, 0x00]; // "mozLz40\0"
  if (typeof content === "string") {
    if (content.length < magic.length) return false;
    return magic.every((byte, i) => content.charCodeAt(i) === byte);
  }
  if (content.length < magic.length) return false;
  return magic.every((byte, i) => content[i] === byte);
}

export function getOccurrence(
  raw: RawDocument,
  occId: OccId,
): RawOccurrence | undefined {
  return hasOwn(raw.occurrences, occId) ? raw.occurrences[occId] : undefined;
}

export function occurrenceAtPath(raw: RawDocument, path: string): RawOccurrence | undefined {
  return raw.order.map((id) => raw.occurrences[id]).find((occ) => occ.path === path);
}
