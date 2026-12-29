/** Shared availability rules for rendering and invoking Open in Firefox. */
import type { DocumentState, NodeId } from "./types";
import { assessOpenInFirefoxUri } from "../schema/places/adapter";

export interface OpenPendingEditor {
  nodeId: NodeId;
  field: string;
}

function isPendingUri(
  pending: OpenPendingEditor | null,
  targetId: NodeId,
): boolean {
  return pending?.nodeId === targetId && pending.field === "uri";
}

export function getOpenInFirefoxError(
  doc: DocumentState | null,
  targetId: NodeId,
  pendingDraft: OpenPendingEditor | null,
  pendingError: OpenPendingEditor | null,
): string | null {
  if (!doc) return "No editable document is open.";
  const node = doc.nodes[targetId];
  if (!node) return `Node "${targetId}" not found.`;
  if (node.kind !== "bookmark") return "Only bookmarks can be opened in Firefox.";
  if (isPendingUri(pendingDraft, targetId) || isPendingUri(pendingError, targetId)) {
    return "Commit or fix the pending URI edit before opening.";
  }
  const assessment = assessOpenInFirefoxUri(node.raw.uri);
  return assessment.ok ? null : assessment.reason;
}
