/** Shared, pure delete dialog/status formatting (delete plan §4.4). */
import { getDisplayName } from "../schema/places/adapter";
import { primaryModifierName } from "../keys/platform";
import type { DeleteCounts, DeletePlan } from "./delete";
import type { DocumentState } from "./types";

export function deleteUndoShortcut(isMac: boolean): string {
  return `${primaryModifierName(isMac)}+Z`;
}

export function deleteDialogSummary(plan: DeletePlan): string {
  const topCount = plan.topIds.length;
  const itemWord = topCount === 1 ? "item" : "items";
  const nodeWord = plan.removedCount === 1 ? "node" : "nodes";
  return `This will delete ${topCount} ${itemWord} (${plan.removedCount} ${nodeWord} including descendants).`;
}

export function deleteKindBreakdown(plan: DeletePlan): string {
  const kinds: Array<[keyof DeleteCounts, string]> = [
    ["folders", "folder"],
    ["bookmarks", "bookmark"],
    ["separators", "separator"],
    ["opaque", "opaque node"],
  ];
  return kinds
    .flatMap(([key, label]) => {
      const count = plan.counts[key];
      return count > 0 ? [`${count} ${label}${count === 1 ? "" : "s"}`] : [];
    })
    .join(", ");
}

export function deleteReferenceWarning(count: number, statusPrefix: boolean): string {
  if (count <= 0) return "";
  const prefix = statusPrefix ? " — " : "";
  return count === 1
    ? `${prefix}Warning: 1 smart bookmark references a removed node through a place: parent query; the reference was left unchanged.`
    : `${prefix}Warning: ${count} smart bookmarks reference removed nodes through place: parent queries; the references were left unchanged.`;
}

export function deleteUndoHint(isMac: boolean): string {
  return `You can undo this with ${deleteUndoShortcut(isMac)} while it remains in the undo history.`;
}

export function deleteStatusMessage(
  beforeDoc: DocumentState,
  plan: DeletePlan,
  isMac: boolean,
): { text: string; kind: "info" | "warning" } {
  const topCount = plan.topIds.length;
  const nodeWord = plan.removedCount === 1 ? "node" : "nodes";
  const undoShortcut = deleteUndoShortcut(isMac);
  let text: string;
  if (topCount === 1) {
    const node = beforeDoc.nodes[plan.topIds[0]];
    const name = node ? getDisplayName(node) || "(untitled)" : "(untitled)";
    text = `Deleted "${name}" (${plan.removedCount} ${nodeWord}) — ${undoShortcut} to undo`;
  } else {
    text = `Deleted ${topCount} items (${plan.removedCount} nodes) — ${undoShortcut} to undo`;
  }
  text += deleteReferenceWarning(plan.placeReferenceCount, true);
  return { text, kind: plan.placeReferenceCount > 0 ? "warning" : "info" };
}
