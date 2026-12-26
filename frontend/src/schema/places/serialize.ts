/**
 * Deterministic 2-space indented UTF-8 serialization and save candidate
 * preparation (plan §7, §11, D5, D6).
 */
import type { DocumentState, NodeId, ValidationReport } from "../../model/types";
import { cloneJsonValue, hasOwn, isRecord, setOwn } from "./safe";
import { prescanJson, type PrescanResult } from "./prescan";
import { parseRaw } from "./raw";
import { validateRaw } from "./validate";

/**
 * Builds the normalized save candidate as a plain JSON object:
 * index = array position for every container (root index 0), empty children
 * omitted, children reattached after all existing non-children fields.
 */
export function buildNormalizedCandidate(doc: DocumentState): Record<string, unknown> {
  const buildNode = (id: NodeId, position: number): Record<string, unknown> => {
    const node = doc.nodes[id];
    if (!node) throw new Error(`Node ${id} not found while building save candidate.`);
    const out: Record<string, unknown> = {};
    let wroteIndex = false;
    for (const key of Object.keys(node.raw)) {
      if (key === "children") continue;
      if (key === "index") {
        setOwn(out, "index", position);
        wroteIndex = true;
      } else {
        setOwn(out, key, node.raw[key]);
      }
    }
    if (!wroteIndex) setOwn(out, "index", position);
    if (node.children.length > 0) {
      const children = node.children.map((childId, index) => buildNode(childId, index));
      setOwn(out, "children", children);
    }
    return out;
  };
  return buildNode(doc.rootId, 0);
}

/** 2-space indented, raw UTF-8, trailing newline, no BOM. */
export function serializeCandidate(candidate: Record<string, unknown>): string {
  return `${JSON.stringify(candidate, null, 2)}\n`;
}

export function serializeDocument(doc: DocumentState): string {
  return serializeCandidate(buildNormalizedCandidate(doc));
}

/**
 * Adapter hook `normalizeContainer(container)`: deep-clones a raw container
 * and normalizes index positions and empty children recursively.
 */
export function normalizeContainer(container: Record<string, unknown>): Record<string, unknown> {
  const normalize = (obj: Record<string, unknown>, position: number): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    let wroteIndex = false;
    for (const key of Object.keys(obj)) {
      if (key === "children") continue;
      if (key === "index") {
        setOwn(out, "index", position);
        wroteIndex = true;
      } else {
        setOwn(out, key, cloneJsonValue(obj[key]));
      }
    }
    if (!wroteIndex) setOwn(out, "index", position);
    if (Array.isArray(obj.children) && obj.children.length > 0) {
      const normalizedChildren = obj.children.map((child, index) =>
        isRecord(child) ? normalize(child, index) : cloneJsonValue(child),
      );
      setOwn(out, "children", normalizedChildren);
    }
    return out;
  };
  return normalize(container, 0);
}

export interface SavePreparation {
  ok: boolean;
  candidate: Record<string, unknown>;
  validation: ValidationReport;
  text: string;
  prescan: PrescanResult | null;
}

/**
 * Save pipeline: build normalized candidate -> validate candidate (errors
 * block save) -> serialize 2-space text -> pre-scan serialized output as a
 * final sanity check. Warnings do not block.
 */
export function prepareSave(doc: DocumentState): SavePreparation {
  const candidate = buildNormalizedCandidate(doc);
  const candidateRaw = parseRaw(candidate);
  const validation = validateRaw(candidateRaw);
  if (validation.errors.length > 0) {
    return {
      ok: false,
      candidate,
      validation,
      text: "",
      prescan: null,
    };
  }
  const text = serializeCandidate(candidate);
  const prescan = prescanJson(text);
  return {
    ok: prescan.ok,
    candidate,
    validation,
    text,
    prescan,
  };
}

export function isCandidateChildrenArrayEmpty(value: unknown): boolean {
  return Array.isArray(value) && value.length === 0;
}

export function hasOwnChildren(obj: Record<string, unknown>): boolean {
  return hasOwn(obj, "children");
}
