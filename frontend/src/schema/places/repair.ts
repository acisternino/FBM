/**
 * Explicit repair actions operating on RawDocument occurrences (plan §11).
 * Every action is pure: the input document is untouched, a fresh RawDocument
 * is returned, and validation is re-run. Nothing is silently rewritten.
 */
import type { OperationEnv, RepairOffer, ValidationReport } from "../../model/types";
import {
  BUILTIN_GUID_TO_MARKER,
  expectedTypeCode,
  getKindFromObject,
  isBuiltinFolderGuid,
  isBuiltinGuid,
  isBuiltinMarker,
} from "./kinds";
import { GUID_RE, parseTagCsv } from "./fields";
import { parseRaw, type OccId, type RawDocument, type RawOccurrence } from "./raw";
import { validateRaw } from "./validate";
import {
  cloneJsonValue,
  deleteOwn,
  hasOwn,
  isRecord,
  parseJsonPointer,
  setOwn,
} from "./safe";

export interface RepairResult {
  raw: RawDocument;
  validation: ValidationReport;
  summary: string;
}

function objectAtPointer(root: Record<string, unknown>, pointer: string): Record<string, unknown> | undefined {
  const segments = parseJsonPointer(pointer);
  let current: unknown = root;
  for (const segment of segments) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined;
      current = current[index];
    } else if (isRecord(current)) {
      if (!hasOwn(current, segment)) return undefined;
      current = current[segment];
    } else {
      return undefined;
    }
  }
  return isRecord(current) ? current : undefined;
}

function targetObject(raw: RawDocument, rootClone: Record<string, unknown>, occId?: OccId) {
  if (!occId) return undefined;
  const occ = raw.occurrences[occId];
  if (!occ) return undefined;
  return objectAtPointer(rootClone, occ.path);
}

function takenGuids(raw: RawDocument): Set<string> {
  const taken = new Set<string>();
  for (const occId of raw.order) {
    const guid = raw.occurrences[occId].object.guid;
    if (typeof guid === "string") taken.add(guid);
  }
  return taken;
}

function takenIds(raw: RawDocument): { taken: Set<number>; highWater: number } {
  const taken = new Set<number>();
  let max = 0;
  for (const occId of raw.order) {
    const id = raw.occurrences[occId].object.id;
    if (typeof id === "number" && Number.isSafeInteger(id) && id >= 1) {
      taken.add(id);
      if (id > max) max = id;
    }
  }
  return { taken, highWater: max + 1 };
}

function allocateFreshGuid(env: OperationEnv, taken: Set<string>): string {
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    const candidate = env.newGuid(taken);
    if (typeof candidate === "string" && GUID_RE.test(candidate) && !taken.has(candidate)) {
      taken.add(candidate);
      return candidate;
    }
  }
  throw new Error("Unable to generate a unique guid.");
}

function allocateFreshId(
  env: OperationEnv,
  taken: Set<number>,
  highWater: number,
): number | null {
  if (!Number.isSafeInteger(highWater) || highWater < 1) return null;
  let next = highWater;
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    let candidate: number;
    try {
      candidate = env.allocId();
    } catch {
      break;
    }
    if (!Number.isSafeInteger(candidate) || candidate < 1) {
      if (attempt > 200) break;
      continue;
    }
    if (candidate >= next && !taken.has(candidate)) {
      taken.add(candidate);
      return candidate;
    }
  }
  while (taken.has(next)) {
    if (next >= Number.MAX_SAFE_INTEGER) return null;
    next += 1;
  }
  if (!Number.isSafeInteger(next)) return null;
  taken.add(next);
  return next;
}

function rebuild(raw: RawDocument, rootClone: Record<string, unknown>, offer: RepairOffer): RepairResult {
  const nextRaw = parseRaw(rootClone);
  const validation = validateRaw(nextRaw);
  return {
    raw: nextRaw,
    validation,
    summary: offer.changeSummary || `Applied repair ${offer.kind}`,
  };
}

export function applyRepair(
  raw: RawDocument,
  offer: RepairOffer,
  env: OperationEnv,
): RepairResult {
  const rootClone = cloneJsonValue(raw.root);

  switch (offer.kind) {
    case "synthesize-missing-guid":
    case "regenerate-duplicate-guid": {
      const target = targetObject(raw, rootClone, offer.occId);
      if (!target) throw new Error(`Repair target occurrence ${offer.occId ?? "?"} not found.`);
      const taken = takenGuids(raw);
      const fixedGuid = offer.params?.fixedGuid;
      if (offer.kind === "synthesize-missing-guid" && typeof fixedGuid === "string") {
        if (!GUID_RE.test(fixedGuid)) throw new Error("Invalid fixed built-in guid in repair offer.");
        if (taken.has(fixedGuid)) {
          throw new Error(`Built-in guid ${JSON.stringify(fixedGuid)} already exists; cannot restore unambiguously.`);
        }
        taken.add(fixedGuid);
        setOwn(target, "guid", fixedGuid);
      } else {
        const guid = allocateFreshGuid(env, taken);
        setOwn(target, "guid", guid);
      }
      break;
    }

    case "synthesize-missing-id":
    case "regenerate-duplicate-id": {
      const target = targetObject(raw, rootClone, offer.occId);
      if (!target) throw new Error(`Repair target occurrence ${offer.occId ?? "?"} not found.`);
      const { taken, highWater } = takenIds(raw);
      const id = allocateFreshId(env, taken, highWater);
      if (id === null) throw new Error("No safe numeric id remaining for repair.");
      setOwn(target, "id", id);
      break;
    }

    case "fix-type-code": {
      const target = targetObject(raw, rootClone, offer.occId);
      if (!target) throw new Error(`Repair target occurrence ${offer.occId ?? "?"} not found.`);
      const kind = getKindFromObject(target);
      const expected = expectedTypeCode(kind);
      if (expected === undefined) throw new Error("typeCode can only be derived from a known type.");
      setOwn(target, "typeCode", expected);
      break;
    }

    case "set-root-marker": {
      const target = targetObject(raw, rootClone, offer.occId);
      if (!target) throw new Error(`Repair target occurrence ${offer.occId ?? "?"} not found.`);
      const guid = typeof target.guid === "string" ? target.guid : undefined;
      const expected =
        (guid ? BUILTIN_GUID_TO_MARKER[guid] : undefined) ??
        (typeof offer.params?.expectedRoot === "string" ? offer.params.expectedRoot : undefined);
      if (!expected || !isBuiltinMarker(expected)) {
        throw new Error("No built-in root marker exists for this guid.");
      }
      setOwn(target, "root", expected);
      break;
    }

    case "omit-empty-children": {
      const target = targetObject(raw, rootClone, offer.occId);
      if (!target) throw new Error(`Repair target occurrence ${offer.occId ?? "?"} not found.`);
      if (Array.isArray(target.children) && target.children.length === 0) {
        deleteOwn(target, "children");
      }
      break;
    }

    case "remove-invalid-children": {
      const target = targetObject(raw, rootClone, offer.occId);
      if (!target) throw new Error(`Repair target occurrence ${offer.occId ?? "?"} not found.`);
      deleteOwn(target, "children");
      break;
    }

    case "reorder-children-by-index": {
      const target = targetObject(raw, rootClone, offer.occId);
      if (!target) throw new Error(`Repair target occurrence ${offer.occId ?? "?"} not found.`);
      if (Array.isArray(target.children)) {
        const entries = target.children.map((entry, position) => ({
          entry,
          position,
          index:
            isRecord(entry) && typeof entry.index === "number" && Number.isFinite(entry.index)
              ? entry.index
              : Number.POSITIVE_INFINITY,
        }));
        entries.sort((a, b) => a.index - b.index || a.position - b.position);
        setOwn(
          target,
          "children",
          entries.map((item) => item.entry),
        );
      }
      break;
    }

    case "reindex-children-by-array-order": {
      const target = targetObject(raw, rootClone, offer.occId);
      if (!target) throw new Error(`Repair target occurrence ${offer.occId ?? "?"} not found.`);
      if (Array.isArray(target.children)) {
        target.children.forEach((entry, position) => {
          if (isRecord(entry)) setOwn(entry, "index", position);
        });
      }
      break;
    }

    case "canonicalize-tags": {
      const target = targetObject(raw, rootClone, offer.occId);
      if (!target) throw new Error(`Repair target occurrence ${offer.occId ?? "?"} not found.`);
      if (typeof target.tags === "string") {
        const parsed = parseTagCsv(target.tags);
        if (parsed.canonical === "") deleteOwn(target, "tags");
        else setOwn(target, "tags", parsed.canonical);
      }
      break;
    }

    case "remove-malformed-child-entry": {
      const target = targetObject(raw, rootClone, offer.occId);
      if (!target) throw new Error(`Repair target occurrence ${offer.occId ?? "?"} not found.`);
      const slotIndex = offer.params?.slotIndex;
      if (
        Array.isArray(target.children) &&
        typeof slotIndex === "number" &&
        Number.isInteger(slotIndex) &&
        slotIndex >= 0 &&
        slotIndex < target.children.length
      ) {
        target.children.splice(slotIndex, 1);
      }
      break;
    }

    default: {
      const exhaustive: never = offer.kind;
      throw new Error(`Unsupported repair kind: ${String(exhaustive)}`);
    }
  }

  return rebuild(raw, rootClone, offer);
}

/**
 * Targeted repair-mode field edit: sets/deletes title, uri or tags on one raw
 * occurrence. The edit is not trusted—validation runs afterward.
 */
export function isRawOccurrenceLocked(raw: RawDocument, occurrence: RawOccurrence): boolean {
  if (occurrence.occId === raw.rootOccId) return true;
  const object = occurrence.object;
  if (typeof object.guid === "string" && isBuiltinGuid(object.guid)) return true;
  let current: RawOccurrence | undefined = occurrence;
  while (current) {
    if (current.parentOccId === raw.rootOccId) {
      const guid = typeof current.object.guid === "string" ? current.object.guid : undefined;
      return !(guid !== undefined && isBuiltinFolderGuid(guid));
    }
    if (current.parentOccId === null) return true;
    current = raw.occurrences[current.parentOccId];
  }
  return true;
}

export function applyRawFieldEdit(
  raw: RawDocument,
  occId: OccId,
  field: "title" | "uri" | "tags",
  value: unknown,
): RepairResult {
  const occurrence = raw.occurrences[occId];
  if (!occurrence) throw new Error(`Occurrence ${occId} not found.`);
  if (field !== "title" && field !== "uri" && field !== "tags") {
    throw new Error(`Field "${String(field)}" is not a targeted repair field.`);
  }
  if (isRawOccurrenceLocked(raw, occurrence)) {
    throw new Error("This node is read-only (built-in/locked root node).");
  }
  const kind = getKindFromObject(occurrence.object);
  if (kind === "opaque") throw new Error("Opaque node fields are read-only.");
  if (field === "title" && kind === "separator") {
    throw new Error("Separator titles are read-only.");
  }
  if ((field === "uri" || field === "tags") && kind !== "bookmark") {
    throw new Error(`Field "${field}" is only editable on bookmarks.`);
  }
  const rootClone = cloneJsonValue(raw.root);
  const target = objectAtPointer(rootClone, occurrence.path);
  if (!target) throw new Error(`Occurrence ${occId} could not be located in the cloned document.`);
  if (value === undefined) {
    deleteOwn(target, field);
  } else {
    setOwn(target, field, cloneJsonValue(value));
  }
  const nextRaw = parseRaw(rootClone);
  const validation = validateRaw(nextRaw);
  return {
    raw: nextRaw,
    validation,
    summary:
      value === undefined
        ? `Delete ${field} on occurrence ${occId}`
        : `Set ${field} on occurrence ${occId}`,
  };
}
