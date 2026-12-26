import { describe, expect, it } from "vitest";
import { createInitialSpikeDoc, flattenSpikeRows, resolveSpikeDrop } from "./spikeModel";

describe("DnD spike model", () => {
  const doc = createInitialSpikeDoc();

  it("flattens visible rows with independent expansion", () => {
    const collapsed = flattenSpikeRows(doc, new Set());
    expect(collapsed.map((r) => r.id)).toEqual(["menu", "toolbar", "unfiled", "mobile"]);
    const expanded = flattenSpikeRows(doc, new Set(["menu"]));
    expect(expanded.map((r) => r.id)).toContain("folderA");
    expect(expanded.map((r) => r.id)).not.toContain("bA");
    const deep = flattenSpikeRows(doc, new Set(["menu", "folderA"]));
    expect(deep.map((r) => r.id)).toContain("bA");
  });

  it("resolves before/after/into drops and rejects invalid targets", () => {
    const intoFolder = resolveSpikeDrop(doc, ["bm01"], "left", "folderA", "into", "move");
    expect(intoFolder).toMatchObject({ valid: true, parentId: "folderA", index: 2 });

    const beforeLocked = resolveSpikeDrop(doc, ["bm01"], "left", "menu", "before", "move");
    expect(beforeLocked.valid).toBe(false);

    const intoLocked = resolveSpikeDrop(doc, ["bm01"], "left", "toolbar", "into", "move");
    expect(intoLocked.valid).toBe(true);

    const selfDescendant = resolveSpikeDrop(doc, ["folderA"], "right", "bA", "into", "move");
    expect(selfDescendant.valid).toBe(false);

    const copyIntoOwnSubtree = resolveSpikeDrop(doc, ["folderA"], "right", "bA", "after", "copy");
    expect(copyIntoOwnSubtree.valid).toBe(false);

    const noOp = resolveSpikeDrop(doc, ["bm01"], "left", "bm02", "before", "move");
    expect(noOp.valid).toBe(false);
    expect(noOp.noOp).toBe(true);
  });

  it("blocks emptying a built-in root on move but allows copy of the last child", () => {
    const moveLast = resolveSpikeDrop(doc, ["t1"], "left", "toolbar", "after", "move");
    expect(moveLast.valid).toBe(false);

    const moveLastOut = resolveSpikeDrop(doc, ["u1"], "left", "toolbar", "into", "move");
    expect(moveLastOut.valid).toBe(false);

    const copyLastOut = resolveSpikeDrop(doc, ["u1"], "left", "toolbar", "into", "copy");
    expect(copyLastOut.valid).toBe(true);

    const reorderInside = resolveSpikeDrop(doc, ["t1"], "left", "t2", "after", "move");
    expect(reorderInside.valid).toBe(true);
  });
});
