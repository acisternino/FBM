import { describe, expect, it } from "vitest";
import { loadPlacesBackup } from "../schema/places/adapter";
import { createRichPlacesDoc } from "../schema/places/fixtures/builders";
import type { DeletePlan } from "./delete";
import {
  deleteDialogSummary,
  deleteKindBreakdown,
  deleteReferenceWarning,
  deleteStatusMessage,
  deleteUndoHint,
  deleteUndoShortcut,
} from "./deletePresentation";
import type { DocumentState } from "./types";

function presentationDoc(): DocumentState {
  const loaded = loadPlacesBackup(JSON.stringify(createRichPlacesDoc()));
  if (loaded.status !== "ok") throw new Error("presentation fixture should load");
  return loaded.document;
}

function makePlan(overrides: Partial<DeletePlan> = {}): DeletePlan {
  return {
    topIds: ["aaaaaaaaaaaa"],
    removedIds: ["aaaaaaaaaaaa"],
    removedCount: 1,
    counts: { folders: 0, bookmarks: 1, separators: 0, opaque: 0 },
    placeReferenceIds: [],
    placeReferenceCount: 0,
    ...overrides,
  };
}

describe("delete presentation strings", () => {
  it("uses the platform undo shortcut and the bounded-history hint verbatim", () => {
    expect(deleteUndoShortcut(false)).toBe("Ctrl+Z");
    expect(deleteUndoShortcut(true)).toBe("Cmd+Z");
    expect(deleteUndoHint(false)).toBe(
      "You can undo this with Ctrl+Z while it remains in the undo history.",
    );
    expect(deleteUndoHint(true)).toBe(
      "You can undo this with Cmd+Z while it remains in the undo history.",
    );
  });

  it("distinguishes top-level item counts from total removed-node counts", () => {
    expect(deleteDialogSummary(makePlan())).toBe(
      "This will delete 1 item (1 node including descendants).",
    );
    expect(
      deleteDialogSummary(makePlan({ removedCount: 10, removedIds: Array(10).fill("x") })),
    ).toBe("This will delete 1 item (10 nodes including descendants).");
    expect(
      deleteDialogSummary(
        makePlan({
          topIds: ["aaaaaaaaaaaa", "bbbbbbbbbbbb"],
          removedIds: ["aaaaaaaaaaaa", "bbbbbbbbbbbb"],
          removedCount: 2,
          counts: { folders: 0, bookmarks: 2, separators: 0, opaque: 0 },
        }),
      ),
    ).toBe("This will delete 2 items (2 nodes including descendants).");
  });

  it("formats non-zero kind counts in fixed order with exact singular/plural labels", () => {
    const plan = makePlan({
      removedCount: 7,
      counts: { folders: 2, bookmarks: 1, separators: 3, opaque: 1 },
    });
    expect(deleteKindBreakdown(plan)).toBe(
      "2 folders, 1 bookmark, 3 separators, 1 opaque node",
    );
    expect(Object.values(plan.counts).reduce((sum, count) => sum + count, 0)).toBe(
      plan.removedCount,
    );
    expect(
      deleteKindBreakdown(
        makePlan({
          removedCount: 4,
          counts: { folders: 1, bookmarks: 1, separators: 1, opaque: 1 },
        }),
      ),
    ).toBe("1 folder, 1 bookmark, 1 separator, 1 opaque node");
    expect(
      deleteKindBreakdown(
        makePlan({ counts: { folders: 0, bookmarks: 2, separators: 0, opaque: 0 } }),
      ),
    ).toBe("2 bookmarks");
    expect(
      deleteKindBreakdown(
        makePlan({ counts: { folders: 0, bookmarks: 0, separators: 0, opaque: 0 } }),
      ),
    ).toBe("");
  });

  it("formats zero, singular, and plural place-reference warnings exactly", () => {
    expect(deleteReferenceWarning(0, false)).toBe("");
    expect(deleteReferenceWarning(0, true)).toBe("");
    expect(deleteReferenceWarning(1, false)).toBe(
      "Warning: 1 smart bookmark references a removed node through a place: parent query; the reference was left unchanged.",
    );
    expect(deleteReferenceWarning(1, true)).toBe(
      " — Warning: 1 smart bookmark references a removed node through a place: parent query; the reference was left unchanged.",
    );
    expect(deleteReferenceWarning(2, false)).toBe(
      "Warning: 2 smart bookmarks reference removed nodes through place: parent queries; the references were left unchanged.",
    );
    expect(deleteReferenceWarning(2, true)).toBe(
      " — Warning: 2 smart bookmarks reference removed nodes through place: parent queries; the references were left unchanged.",
    );
  });

  it("formats single-top-level status names, node plurality, shortcuts, and untitled fallback", () => {
    const doc = presentationDoc();
    expect(deleteStatusMessage(doc, makePlan(), false)).toEqual({
      text: 'Deleted "Zebra" (1 node) — Ctrl+Z to undo',
      kind: "info",
    });
    expect(
      deleteStatusMessage(doc, makePlan({ removedCount: 4 }), true),
    ).toEqual({
      text: 'Deleted "Zebra" (4 nodes) — Cmd+Z to undo',
      kind: "info",
    });

    const untitledNode = doc.nodes["aaaaaaaaaaaa"];
    const untitledDoc: DocumentState = {
      ...doc,
      nodes: {
        ...doc.nodes,
        "aaaaaaaaaaaa": {
          ...untitledNode,
          raw: { ...untitledNode.raw, title: "" },
        },
      },
    };
    expect(deleteStatusMessage(untitledDoc, makePlan(), false).text).toBe(
      'Deleted "(untitled)" (1 node) — Ctrl+Z to undo',
    );
  });

  it("formats multi-top-level status and appends exact warning text with warning kind", () => {
    const doc = presentationDoc();
    const multi = makePlan({
      topIds: ["aaaaaaaaaaaa", "bbbbbbbbbbbb"],
      removedIds: ["aaaaaaaaaaaa", "bbbbbbbbbbbb", "cccccccccccc"],
      removedCount: 3,
      counts: { folders: 1, bookmarks: 2, separators: 0, opaque: 0 },
    });
    expect(deleteStatusMessage(doc, multi, false)).toEqual({
      text: "Deleted 2 items (3 nodes) — Ctrl+Z to undo",
      kind: "info",
    });
    expect(
      deleteStatusMessage(doc, { ...multi, placeReferenceCount: 1 }, false),
    ).toEqual({
      text: "Deleted 2 items (3 nodes) — Ctrl+Z to undo — Warning: 1 smart bookmark references a removed node through a place: parent query; the reference was left unchanged.",
      kind: "warning",
    });
    expect(
      deleteStatusMessage(doc, { ...multi, placeReferenceCount: 2 }, true),
    ).toEqual({
      text: "Deleted 2 items (3 nodes) — Cmd+Z to undo — Warning: 2 smart bookmarks reference removed nodes through place: parent queries; the references were left unchanged.",
      kind: "warning",
    });
  });
});
