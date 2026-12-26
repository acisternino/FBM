/**
 * Milestone 1 vertical-slice preview helpers. Milestone 2 replaces this
 * module with the full raw-text pre-scan, RawDocument occurrence tree,
 * validation and projection pipeline. This is intentionally the only module
 * that touches the Places JSON shape for now.
 */
export interface ParsedPlacesPreview {
  document: Record<string, unknown>;
  nodeCount: number;
}

export function parsePlacesPreview(text: string): ParsedPlacesPreview {
  const parsed: unknown = JSON.parse(text);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Top-level JSON value is not an object.");
  }
  const document = parsed as Record<string, unknown>;
  return { document, nodeCount: countNodes(document) };
}

export function countNodes(root: unknown): number {
  if (root === null || typeof root !== "object" || Array.isArray(root)) return 0;
  let count = 1;
  const children = (root as Record<string, unknown>).children;
  if (Array.isArray(children)) {
    for (const child of children) {
      count += countNodes(child);
    }
  }
  return count;
}

/**
 * Provisional 2-space indented serialization for the Milestone 1 Save As
 * slice. The real schema serializer lands in Milestone 2.
 */
export function formatPlacesJson(document: Record<string, unknown>): string {
  return JSON.stringify(document, null, 2) + "\n";
}
