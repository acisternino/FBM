/**
 * Validation on the RawDocument occurrence tree (plan §11).
 * Errors block projection/save and put the document in repair mode; warnings
 * do not block. Nothing is rewritten here.
 */
import type {
  RepairKind,
  RepairOffer,
  ValidationIssue,
  ValidationReport,
  ValidationSeverity,
} from "../../model/types";
import {
  BUILTIN_FOLDER_ROOTS,
  BUILTIN_GUID_TO_MARKER,
  BUILTIN_MARKER_TO_GUID,
  DOCUMENT_ROOT_GUID,
  expectedTypeCode,
  getKindFromObject,
  isBuiltinFolderGuid,
  isBuiltinMarker,
} from "./kinds";
import {
  MAX_DOCUMENT_DEPTH,
  MAX_JSON_NESTING,
  SOFT_DEPTH_WARNING,
  SOFT_NODE_COUNT_WARNING,
} from "./limits";
import {
  GUID_RE,
  TITLE_SOFT_WARNING_LENGTH,
  isKnownField,
  isUnusualUriScheme,
  isValidUri,
  parseTagCsv,
} from "./fields";
import type { OccId, RawDocument, RawOccurrence } from "./raw";
import { hasOwn, isRecord, joinJsonPointer } from "./safe";

function isNonNegativeSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && Number.isSafeInteger(value) && value >= 0;
}

function previewValue(value: unknown): string {
  try {
    const json = JSON.stringify(value);
    if (json === undefined) return String(value);
    return json.length > 60 ? `${json.slice(0, 57)}...` : json;
  } catch {
    return String(value);
  }
}

class ReportBuilder {
  readonly errors: ValidationIssue[] = [];
  readonly warnings: ValidationIssue[] = [];
  readonly opaqueOccIds: string[] = [];
  readonly repairOffers: RepairOffer[] = [];
  private issueCounter = 0;
  private readonly offerIds = new Set<string>();

  issue(
    severity: ValidationSeverity,
    code: string,
    message: string,
    path: string,
    extra?: { occId?: OccId; field?: string; context?: Record<string, unknown> },
  ): void {
    this.issueCounter += 1;
    const issue: ValidationIssue = {
      id: `issue-${this.issueCounter}`,
      severity,
      code,
      message,
      path,
      occId: extra?.occId,
      field: extra?.field,
      context: extra?.context,
    };
    if (severity === "error") this.errors.push(issue);
    else this.warnings.push(issue);
  }

  offer(
    kind: RepairKind,
    label: string,
    description: string,
    changeSummary: string,
    opts?: {
      occId?: OccId;
      path?: string;
      field?: string;
      params?: Record<string, unknown>;
    },
  ): void {
    const id = [
      "repair",
      kind,
      opts?.occId ?? "",
      opts?.field ?? "",
      String(opts?.params?.slotIndex ?? ""),
      String(opts?.params?.expectedRoot ?? ""),
      String(opts?.params?.expectedTypeCode ?? ""),
    ].join(":");
    if (this.offerIds.has(id)) return;
    this.offerIds.add(id);
    this.repairOffers.push({
      id,
      kind,
      label,
      description,
      changeSummary,
      occId: opts?.occId,
      path: opts?.path,
      field: opts?.field,
      params: opts?.params,
    });
  }

  report(): ValidationReport {
    return {
      errors: this.errors,
      warnings: this.warnings,
      opaqueOccIds: this.opaqueOccIds,
      repairOffers: this.repairOffers,
    };
  }
}

function checkSafeNumbers(root: unknown, b: ReportBuilder): void {
  const stack: Array<{ value: unknown; pointer: string; depth: number }> = [
    { value: root, pointer: "", depth: 0 },
  ];
  while (stack.length > 0) {
    const item = stack.pop()!;
    if (item.depth > MAX_JSON_NESTING) {
      b.issue(
        "error",
        "depth-limit",
        `JSON nesting exceeds the maximum supported depth of ${MAX_JSON_NESTING} at ${item.pointer || "/"}.`,
        item.pointer,
      );
      continue;
    }
    if (typeof item.value === "number") {
      if (!Number.isFinite(item.value)) {
        b.issue(
          "error",
          "unsafe-number",
          `Non-finite number at ${item.pointer || "/"} is not allowed.`,
          item.pointer,
        );
      } else if (Math.abs(item.value) > Number.MAX_SAFE_INTEGER) {
        b.issue(
          "error",
          "unsafe-number",
          `Number ${item.value} at ${item.pointer || "/"} is outside ±(2^53−1).`,
          item.pointer,
        );
      }
      continue;
    }
    if (Array.isArray(item.value)) {
      for (let index = item.value.length - 1; index >= 0; index -= 1) {
        stack.push({
          value: item.value[index],
          pointer: joinJsonPointer(item.pointer, index),
          depth: item.depth + 1,
        });
      }
      continue;
    }
    if (isRecord(item.value)) {
      const keys = Object.keys(item.value);
      for (let index = keys.length - 1; index >= 0; index -= 1) {
        const key = keys[index];
        stack.push({
          value: item.value[key],
          pointer: joinJsonPointer(item.pointer, key),
          depth: item.depth + 1,
        });
      }
    }
  }
}

function validateChildren(
  occ: RawOccurrence,
  raw: RawDocument,
  b: ReportBuilder,
): void {
  const childrenPath = joinJsonPointer(occ.path, "children");
  if (occ.childrenIssue) {
    b.issue(
      "error",
      "malformed-children",
      `Field "children" must be an array (${occ.childrenIssue}).`,
      childrenPath,
      { occId: occ.occId, field: "children" },
    );
    b.offer(
      "remove-invalid-children",
      "Remove invalid children field",
      `Delete the malformed "children" value on ${occ.path || "/"}.`,
      `Remove malformed children value on occurrence ${occ.occId}`,
      { occId: occ.occId, path: childrenPath, field: "children" },
    );
    return;
  }

  const rawChildren = hasOwn(occ.object, "children") ? occ.object.children : undefined;
  if (!Array.isArray(rawChildren)) return;

  if (rawChildren.length === 0) {
    b.issue(
      "warning",
      "empty-children-array",
      'Empty "children": [] is tolerated on load and omitted on save.',
      childrenPath,
      { occId: occ.occId, field: "children" },
    );
    b.offer(
      "omit-empty-children",
      "Omit empty children array",
      `Remove "children": [] from ${occ.path || "/"}.`,
      `Remove empty children array on occurrence ${occ.occId}`,
      { occId: occ.occId, path: childrenPath, field: "children" },
    );
  }

  for (const slot of occ.children) {
    if (slot.occId === null) {
      b.issue(
        "error",
        "malformed-children-entry",
        `Child entry at index ${slot.slot} is not an object (${previewValue(slot.value)}).`,
        slot.path,
        { occId: occ.occId, field: "children", context: { slot: slot.slot } },
      );
      b.offer(
        "remove-malformed-child-entry",
        "Remove malformed child entry",
        `Remove child entry ${slot.slot} from ${occ.path || "/"}.`,
        `Remove malformed child entry at slot ${slot.slot} of occurrence ${occ.occId}`,
        {
          occId: occ.occId,
          path: slot.path,
          field: "children",
          params: { slotIndex: slot.slot, preview: previewValue(slot.value) },
        },
      );
    }
  }

  let previous: number | undefined;
  let outOfOrder = false;
  let hasGap = false;
  for (const slot of occ.children) {
    if (!slot.occId) continue;
    const childObj = raw.occurrences[slot.occId].object;
    const index = childObj.index;
    if (!isNonNegativeSafeInt(index)) continue;
    if (previous === undefined) {
      if (index > 0) hasGap = true;
    } else if (index <= previous) {
      outOfOrder = true;
      break;
    } else if (index > previous + 1) {
      hasGap = true;
    }
    previous = index;
  }

  if (outOfOrder) {
    b.issue(
      "error",
      "index-order",
      "Child index values must be strictly increasing in array order (gaps are allowed).",
      childrenPath,
      { occId: occ.occId, field: "children" },
    );
    b.offer(
      "reorder-children-by-index",
      "Reorder children by index",
      `Sort the children of ${occ.path || "/"} by their stored index values.`,
      `Reorder children array of occurrence ${occ.occId} by index`,
      { occId: occ.occId, path: childrenPath, field: "children" },
    );
    b.offer(
      "reindex-children-by-array-order",
      "Re-index children by array order",
      `Set index = position for the current child order of ${occ.path || "/"}.`,
      `Re-index children of occurrence ${occ.occId} to 0..n-1 in array order`,
      { occId: occ.occId, path: childrenPath, field: "children" },
    );
  } else if (hasGap) {
    b.issue(
      "warning",
      "index-gap",
      "Child index values have gaps; gaps are allowed and normalized on save.",
      childrenPath,
      { occId: occ.occId, field: "children" },
    );
    b.offer(
      "reindex-children-by-array-order",
      "Normalize indexes to array positions",
      `Set index = position for the current child order of ${occ.path || "/"}.`,
      `Re-index children of occurrence ${occ.occId} to 0..n-1 in array order`,
      { occId: occ.occId, path: childrenPath, field: "children" },
    );
  }
}

/** Validates a RawDocument occurrence tree and returns a report. */
export function validateRaw(raw: RawDocument): ValidationReport {
  const b = new ReportBuilder();

  // Defense in depth: whole-document post-parse safe-number check.
  checkSafeNumbers(raw.root, b);

  const existingGuids = new Set<string>();
  for (const occId of raw.order) {
    const guid = raw.occurrences[occId].object.guid;
    if (typeof guid === "string") existingGuids.add(guid);
  }

  const guidMap = new Map<string, RawOccurrence[]>();
  const idMap = new Map<number, RawOccurrence[]>();
  let maxDepth = 0;

  const rootOcc = raw.occurrences[raw.rootOccId];

  for (const occId of raw.order) {
    const occ = raw.occurrences[occId];
    const obj = occ.object;
    const kind = getKindFromObject(obj);
    const opaque = kind === "opaque";
    const isRootOcc = occId === raw.rootOccId;
    maxDepth = Math.max(maxDepth, occ.depth);
    if (opaque) b.opaqueOccIds.push(occId);
    if (occ.depth > MAX_DOCUMENT_DEPTH) {
      b.issue(
        "error",
        "depth-limit",
        `Node depth ${occ.depth} exceeds the maximum supported depth of ${MAX_DOCUMENT_DEPTH}.`,
        occ.path,
        { occId },
      );
    }

    // ---- type / typeCode / opacity ----
    if (opaque) {
      if (hasOwn(obj, "typeCode") && (typeof obj.typeCode !== "number" || !Number.isInteger(obj.typeCode))) {
        b.issue(
          "error",
          "invalid-field-type",
          'Field "typeCode" must be an integer.',
          joinJsonPointer(occ.path, "typeCode"),
          { occId, field: "typeCode" },
        );
      }
      if (!hasOwn(obj, "type")) {
        b.issue(
          "warning",
          "opaque-kind",
          'Node is missing "type"; treated as opaque and preserved read-only.',
          occ.path,
          { occId, field: "type" },
        );
      } else if (typeof obj.type !== "string") {
        b.issue(
          "error",
          "invalid-field-type",
          'Field "type" must be a string.',
          joinJsonPointer(occ.path, "type"),
          { occId, field: "type" },
        );
        b.issue(
          "warning",
          "opaque-kind",
          'Node has an invalid "type"; treated as opaque and preserved read-only.',
          occ.path,
          { occId, field: "type" },
        );
      } else {
        b.issue(
          "warning",
          "opaque-kind",
          `Unknown node type ${JSON.stringify(obj.type)}; treated as opaque and preserved read-only.`,
          occ.path,
          { occId, field: "type" },
        );
      }
    } else {
      const expected = expectedTypeCode(kind) as number;
      if (!hasOwn(obj, "typeCode") || typeof obj.typeCode !== "number" || !Number.isInteger(obj.typeCode)) {
        b.issue(
          "error",
          "invalid-field-type",
          'Field "typeCode" must be an integer.',
          joinJsonPointer(occ.path, "typeCode"),
          { occId, field: "typeCode" },
        );
        b.offer(
          "fix-type-code",
          "Fix typeCode from type",
          `Set typeCode = ${expected} to match type ${JSON.stringify(obj.type)}.`,
          `Set typeCode = ${expected} on occurrence ${occId}`,
          { occId, field: "typeCode", params: { expectedTypeCode: expected } },
        );
      } else if (obj.typeCode !== expected) {
        b.issue(
          "error",
          "type-typeCode-mismatch",
          `typeCode ${obj.typeCode} does not match type ${JSON.stringify(obj.type)} (expected ${expected}).`,
          joinJsonPointer(occ.path, "typeCode"),
          { occId, field: "typeCode" },
        );
        b.offer(
          "fix-type-code",
          "Fix typeCode from type",
          `Set typeCode = ${expected} to match type ${JSON.stringify(obj.type)}.`,
          `Set typeCode = ${expected} on occurrence ${occId}`,
          { occId, field: "typeCode", params: { expectedTypeCode: expected } },
        );
      }
    }

    // ---- guid ----
    const rootMarker = typeof obj.root === "string" ? obj.root : undefined;
    const fixedGuidForNode = isRootOcc
      ? DOCUMENT_ROOT_GUID
      : rootMarker && isBuiltinMarker(rootMarker)
        ? BUILTIN_MARKER_TO_GUID[rootMarker]
        : undefined;
    const offerGuidSynthesis = (replacement: boolean) => {
      if (fixedGuidForNode) {
        if (existingGuids.has(fixedGuidForNode)) return; // ambiguous/unfixable fixed identity
        b.offer(
          "synthesize-missing-guid",
          `Restore built-in guid ${JSON.stringify(fixedGuidForNode)}`,
          "Restore the fixed built-in guid derived from the root marker.",
          `Set guid = ${JSON.stringify(fixedGuidForNode)} on occurrence ${occId}`,
          {
            occId,
            field: "guid",
            params: { fixedGuid: fixedGuidForNode },
          },
        );
        return;
      }
      b.offer(
        "synthesize-missing-guid",
        replacement ? "Replace invalid guid" : "Generate missing guid",
        "Assign a fresh 12-char guid.",
        `${replacement ? "Replace" : "Generate"} guid on occurrence ${occId}`,
        { occId, field: "guid" },
      );
    };
    let guid: string | undefined;
    if (!hasOwn(obj, "guid")) {
      b.issue("error", "missing-guid", 'Required field "guid" is missing.', joinJsonPointer(occ.path, "guid"), {
        occId,
        field: "guid",
      });
      offerGuidSynthesis(false);
    } else if (typeof obj.guid !== "string") {
      b.issue("error", "invalid-guid", 'Field "guid" must be a string.', joinJsonPointer(occ.path, "guid"), {
        occId,
        field: "guid",
      });
      offerGuidSynthesis(true);
    } else {
      guid = obj.guid;
      if (!GUID_RE.test(guid)) {
        b.issue(
          "error",
          "invalid-guid-format",
          `guid ${JSON.stringify(guid)} must match ^[A-Za-z0-9_-]{12}$.`,
          joinJsonPointer(occ.path, "guid"),
          { occId, field: "guid" },
        );
        offerGuidSynthesis(true);
      }
      const list = guidMap.get(guid);
      if (list) list.push(occ);
      else guidMap.set(guid, [occ]);
    }

    // ---- id ----
    let id: number | undefined;
    if (!hasOwn(obj, "id")) {
      b.issue("error", "missing-id", 'Required field "id" is missing.', joinJsonPointer(occ.path, "id"), {
        occId,
        field: "id",
      });
      b.offer("synthesize-missing-id", "Generate missing id", "Assign a fresh numeric id from the high-water mark.", `Allocate a new id on occurrence ${occId}`, {
        occId,
        field: "id",
      });
    } else if (typeof obj.id !== "number" || !Number.isInteger(obj.id) || obj.id < 1 || !Number.isSafeInteger(obj.id)) {
      b.issue("error", "invalid-id", 'Field "id" must be an integer >= 1.', joinJsonPointer(occ.path, "id"), {
        occId,
        field: "id",
      });
      b.offer("synthesize-missing-id", "Replace invalid id", "Assign a fresh numeric id from the high-water mark.", `Allocate a new id on occurrence ${occId}`, {
        occId,
        field: "id",
      });
    } else {
      id = obj.id;
      const list = idMap.get(id);
      if (list) list.push(occ);
      else idMap.set(id, [occ]);
    }

    // ---- title (common to all nodes) ----
    if (!hasOwn(obj, "title") || typeof obj.title !== "string") {
      b.issue("error", "invalid-title", 'Field "title" must be a string.', joinJsonPointer(occ.path, "title"), {
        occId,
        field: "title",
      });
    } else {
      if (kind === "separator" && obj.title !== "") {
        b.issue(
          "error",
          "separator-title",
          'Separator title must be "".',
          joinJsonPointer(occ.path, "title"),
          { occId, field: "title" },
        );
      }
      if (obj.title.length > TITLE_SOFT_WARNING_LENGTH) {
        b.issue(
          "warning",
          "long-title",
          `Title exceeds ${TITLE_SOFT_WARNING_LENGTH} characters.`,
          joinJsonPointer(occ.path, "title"),
          { occId, field: "title" },
        );
      }
    }

    if (!opaque) {
      // ---- forbidden fields ----
      const forbidden: string[] =
        kind === "bookmark"
          ? ["children"]
          : kind === "folder"
            ? ["uri", "tags", "iconUri"]
            : ["uri", "tags", "iconUri", "children"];
      for (const field of forbidden) {
        if (hasOwn(obj, field)) {
          b.issue(
            "error",
            "forbidden-field",
            `Field "${field}" is not allowed on a ${kind}.`,
            joinJsonPointer(occ.path, field),
            { occId, field },
          );
        }
      }

      // ---- bookmark-specific fields ----
      if (kind === "bookmark") {
        if (!hasOwn(obj, "uri") || typeof obj.uri !== "string") {
          b.issue("error", "invalid-uri", 'Required field "uri" must be a non-empty string.', joinJsonPointer(occ.path, "uri"), {
            occId,
            field: "uri",
          });
        } else if (!isValidUri(obj.uri)) {
          b.issue(
            "error",
            "invalid-uri",
            `uri ${JSON.stringify(obj.uri)} must be non-empty and match scheme://... with no whitespace.`,
            joinJsonPointer(occ.path, "uri"),
            { occId, field: "uri" },
          );
        } else if (isUnusualUriScheme(obj.uri)) {
          b.issue(
            "warning",
            "unusual-uri-scheme",
            `URI scheme is not http, https or place: ${JSON.stringify(obj.uri)}.`,
            joinJsonPointer(occ.path, "uri"),
            { occId, field: "uri" },
          );
        }

        if (hasOwn(obj, "tags")) {
          if (typeof obj.tags !== "string") {
            b.issue("error", "invalid-tags", 'Field "tags" must be a CSV string.', joinJsonPointer(occ.path, "tags"), {
              occId,
              field: "tags",
            });
          } else {
            const parsed = parseTagCsv(obj.tags);
            if (parsed.hasEmptyToken) {
              b.issue(
                "error",
                "invalid-tags",
                'Field "tags" contains an empty tag.',
                joinJsonPointer(occ.path, "tags"),
                { occId, field: "tags" },
              );
            }
            if (parsed.hasTooLongTag) {
              b.issue(
                "error",
                "invalid-tags",
                "Each tag must be at most 100 characters long.",
                joinJsonPointer(occ.path, "tags"),
                { occId, field: "tags" },
              );
            }
            if (!parsed.hasEmptyToken && !parsed.hasTooLongTag && parsed.isNonCanonical) {
              b.issue(
                "warning",
                "non-canonical-tags",
                `Tags are not canonical (trimmed, sorted and deduped): ${JSON.stringify(parsed.canonical)}.`,
                joinJsonPointer(occ.path, "tags"),
                { occId, field: "tags" },
              );
            }
            if (!parsed.hasTooLongTag && (parsed.isNonCanonical || parsed.hasDuplicates || parsed.hasEmptyToken)) {
              b.offer(
                "canonicalize-tags",
                "Canonicalize tags",
                `Rewrite tags as ${JSON.stringify(parsed.canonical)}${parsed.canonical === "" ? " (remove tags key)" : ""}.`,
                `Canonicalize tags on occurrence ${occId}`,
                { occId, field: "tags", params: { canonical: parsed.canonical } },
              );
            }
          }
        }

        if (hasOwn(obj, "iconUri") && typeof obj.iconUri !== "string") {
          b.issue(
            "error",
            "invalid-field-type",
            'Field "iconUri" must be a string.',
            joinJsonPointer(occ.path, "iconUri"),
            { occId, field: "iconUri" },
          );
        }
      }

    }

    // ---- index (common to all nodes) ----
    if (!isNonNegativeSafeInt(obj.index)) {
      b.issue("error", "invalid-index", 'Field "index" must be an integer >= 0.', joinJsonPointer(occ.path, "index"), {
        occId,
        field: "index",
      });
    }

    // ---- timestamps (common to all nodes) ----
    const dateAddedValid = isNonNegativeSafeInt(obj.dateAdded);
    const lastModifiedValid = isNonNegativeSafeInt(obj.lastModified);
    if (!dateAddedValid) {
      b.issue(
        "error",
        "invalid-timestamp",
        'Field "dateAdded" must be a non-negative integer (µs epoch).',
        joinJsonPointer(occ.path, "dateAdded"),
        { occId, field: "dateAdded" },
      );
    }
    if (!lastModifiedValid) {
      b.issue(
        "error",
        "invalid-timestamp",
        'Field "lastModified" must be a non-negative integer (µs epoch).',
        joinJsonPointer(occ.path, "lastModified"),
        { occId, field: "lastModified" },
      );
    }
    if (dateAddedValid && lastModifiedValid && (obj.lastModified as number) < (obj.dateAdded as number)) {
      b.issue(
        "error",
        "timestamp-order",
        "lastModified must be >= dateAdded.",
        joinJsonPointer(occ.path, "lastModified"),
        { occId, field: "lastModified" },
      );
    }

    // ---- children structure / index order (all nodes with children) ----
    if (hasOwn(obj, "children") || occ.childrenIssue) {
      validateChildren(occ, raw, b);
    }

    // ---- root marker / built-in structure checks ----
    const expectedMarker = guid !== undefined ? BUILTIN_GUID_TO_MARKER[guid] : undefined;
    const hasRootField = hasOwn(obj, "root");

    if (isRootOcc) {
      if (guid !== DOCUMENT_ROOT_GUID) {
        b.issue(
          "error",
          "invalid-document-root",
          `Document root must have guid "${DOCUMENT_ROOT_GUID}".`,
          joinJsonPointer(occ.path, "guid"),
          { occId, field: "guid" },
        );
      }
      if (kind !== "folder") {
        b.issue(
          "error",
          "invalid-document-root",
          'Document root must be a folder ("text/x-moz-place-container", typeCode 2).',
          joinJsonPointer(occ.path, "type"),
          { occId, field: "type" },
        );
      }
      if (obj.root !== "placesRoot") {
        b.issue(
          "error",
          "invalid-document-root",
          'Document root must have root "placesRoot".',
          joinJsonPointer(occ.path, "root"),
          { occId, field: "root" },
        );
      }
      if (guid === DOCUMENT_ROOT_GUID && obj.root !== "placesRoot") {
        b.offer(
          "set-root-marker",
          'Set root marker "placesRoot"',
          'Set root marker from the built-in document root guid.',
          `Set root = "placesRoot" on occurrence ${occId}`,
          { occId, field: "root", params: { expectedRoot: "placesRoot" } },
        );
      }
    }

    if (expectedMarker) {
      if (guid !== DOCUMENT_ROOT_GUID) {
        if (occ.parentOccId !== raw.rootOccId) {
          b.issue(
            "error",
            "builtin-wrong-depth",
            `Built-in root "${guid}" must be a direct child of the document root.`,
            occ.path,
            { occId, field: "guid" },
          );
        }
        if (kind !== "folder") {
          b.issue(
            "error",
            "builtin-wrong-kind",
            `Built-in root "${guid}" must be a folder.`,
            joinJsonPointer(occ.path, "type"),
            { occId, field: "type" },
          );
        }
      } else if (occ.parentOccId !== null) {
        b.issue(
          "error",
          "builtin-wrong-depth",
          `Document root guid "${DOCUMENT_ROOT_GUID}" must be the top-level occurrence.`,
          occ.path,
          { occId, field: "guid" },
        );
      }

      if (!isRootOcc && obj.root !== expectedMarker) {
        b.issue(
          "error",
          "builtin-root-marker",
          `Built-in root "${guid}" must have root ${JSON.stringify(expectedMarker)}.`,
          joinJsonPointer(occ.path, "root"),
          { occId, field: "root" },
        );
        b.offer(
          "set-root-marker",
          `Set root marker ${JSON.stringify(expectedMarker)}`,
          `Set the immutable root marker from guid ${guid}.`,
          `Set root = ${JSON.stringify(expectedMarker)} on occurrence ${occId}`,
          { occId, field: "root", params: { expectedRoot: expectedMarker } },
        );
      }
    } else if (guid !== undefined) {
      if (hasRootField) {
        const marker = obj.root;
        const legacyAllowed = marker === "tagsFolder" && occ.parentOccId === raw.rootOccId;
        if (!legacyAllowed) {
          if (typeof marker === "string" && isBuiltinMarker(marker)) {
            b.issue(
              "error",
              "root-marker-guid-mismatch",
              `Root marker ${JSON.stringify(marker)} does not belong to guid "${guid}".`,
              joinJsonPointer(occ.path, "root"),
              { occId, field: "root" },
            );
          } else {
            b.issue(
              "error",
              "forbidden-root-field",
              'Field "root" is only allowed on built-in roots (legacy tagsFolder on a root child is preserved with a warning).',
              joinJsonPointer(occ.path, "root"),
              { occId, field: "root" },
            );
          }
        }
      }
    } else if (hasRootField) {
      b.issue(
        "error",
        "forbidden-root-field",
        'Field "root" is only allowed on built-in roots.',
        joinJsonPointer(occ.path, "root"),
        { occId, field: "root" },
      );
    }

    // ---- unknown fields ----
    for (const key of Object.keys(obj)) {
      if (!isKnownField(key)) {
        b.issue(
          "warning",
          "unknown-field",
          `Unknown field ${JSON.stringify(key)} is preserved read-only.`,
          joinJsonPointer(occ.path, key),
          { occId, field: key },
        );
      }
    }
  }

  // ---- duplicate guids / ids ----
  for (const [guid, list] of guidMap) {
    if (list.length < 2) continue;
    for (let i = 1; i < list.length; i += 1) {
      const duplicate = list[i];
      b.issue(
        "error",
        "duplicate-guid",
        `Duplicate guid ${JSON.stringify(guid)} (first at ${list[0].path || "/"}).`,
        joinJsonPointer(duplicate.path, "guid"),
        { occId: duplicate.occId, field: "guid" },
      );
      b.offer(
        "regenerate-duplicate-guid",
        "Regenerate duplicate guid",
        `Assign a fresh guid to the later occurrence (${duplicate.path || "/"}).`,
        `Regenerate duplicate guid on occurrence ${duplicate.occId}`,
        { occId: duplicate.occId, field: "guid", params: { originalOccId: list[0].occId } },
      );
    }
  }
  for (const [id, list] of idMap) {
    if (list.length < 2) continue;
    for (let i = 1; i < list.length; i += 1) {
      const duplicate = list[i];
      b.issue(
        "error",
        "duplicate-id",
        `Duplicate id ${id} (first at ${list[0].path || "/"}).`,
        joinJsonPointer(duplicate.path, "id"),
        { occId: duplicate.occId, field: "id" },
      );
      b.offer(
        "regenerate-duplicate-id",
        "Regenerate duplicate id",
        `Assign a fresh numeric id to the later occurrence (${duplicate.path || "/"}).`,
        `Regenerate duplicate id on occurrence ${duplicate.occId}`,
        { occId: duplicate.occId, field: "id", params: { originalOccId: list[0].occId } },
      );
    }
  }

  // ---- root children: extra/legacy root-level nodes, missing/empty built-ins ----
  for (const childOccId of rootOcc.childOccIds) {
    const childOcc = raw.occurrences[childOccId];
    const childObj = childOcc.object;
    const childGuid = typeof childObj.guid === "string" ? childObj.guid : undefined;
    if (childGuid && isBuiltinFolderGuid(childGuid)) continue;
    if (childObj.root === "tagsFolder") {
      b.issue(
        "warning",
        "legacy-root-node",
        'Legacy root-level node (root: "tagsFolder") is preserved read-only.',
        childOcc.path,
        { occId: childOccId, field: "root" },
      );
    } else {
      b.issue(
        "warning",
        "extra-root-node",
        `Extra root-level node ${childGuid ? JSON.stringify(childGuid) : ""} is preserved read-only.`,
        childOcc.path,
        { occId: childOccId, field: "guid" },
      );
    }
  }

  for (const builtin of BUILTIN_FOLDER_ROOTS) {
    const direct = rootOcc.childOccIds
      .map((id) => raw.occurrences[id])
      .filter((occ) => occ.object.guid === builtin.guid);
    if (direct.length === 0) {
      b.issue(
        "error",
        "missing-builtin-root",
        `Missing built-in root "${builtin.label}" (${builtin.guid}, root: "${builtin.marker}").`,
        joinJsonPointer(rootOcc.path, "children"),
        {
          occId: rootOcc.occId,
          field: "children",
          context: { guid: builtin.guid, marker: builtin.marker },
        },
      );
      continue;
    }
    for (const occ of direct) {
      const obj = occ.object;
      const kind = getKindFromObject(obj);
      const noChildren = !hasOwn(obj, "children") || (Array.isArray(obj.children) && obj.children.length === 0);
      if (kind === "folder" && noChildren && !occ.childrenIssue) {
        b.issue(
          "warning",
          "empty-builtin-root",
          `Built-in root "${builtin.label}" is empty; Firefox skips empty roots on import.`,
          joinJsonPointer(occ.path, "children"),
          { occId: occ.occId, field: "children" },
        );
      }
    }
  }

  if (raw.nodeCount > SOFT_NODE_COUNT_WARNING) {
    b.issue(
      "warning",
      "large-document",
      `Document has ${raw.nodeCount} nodes (more than ${SOFT_NODE_COUNT_WARNING.toLocaleString("en-US")}).`,
      "",
    );
  }
  if (maxDepth > SOFT_DEPTH_WARNING) {
    b.issue(
      "warning",
      "deep-tree",
      `Document tree depth ${maxDepth} exceeds ${SOFT_DEPTH_WARNING}.`,
      "",
    );
  }

  return b.report();
}
