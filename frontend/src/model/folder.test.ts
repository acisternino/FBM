import { describe, expect, it } from "vitest";
import type { DocumentState, OperationEnv } from "./types";
import { insertFolderInside } from "./operations";
import { canAddFolderInside, planFolderInside } from "./folder";
import {
  createOperationEnv,
  loadPlacesBackup,
  prepareSave,
} from "../schema/places/adapter";
import { createIdAllocator } from "../schema/places/identity";
import {
  createRichPlacesDoc,
  createValidPlacesDoc,
  findChild,
  makeFolder,
} from "../schema/places/fixtures/builders";

function loadDoc(raw: Record<string, unknown>): DocumentState {
  const loaded = loadPlacesBackup(JSON.stringify(raw));
  if (loaded.status !== "ok") throw new Error("fixture should be valid");
  return loaded.document;
}

function makeRichDoc(): DocumentState {
  return loadDoc(createRichPlacesDoc());
}

function makeEnv(state: DocumentState, now = 7000): OperationEnv {
  let guidCounter = 0;
  return createOperationEnv({
    now: () => now,
    nextId: state.nextId,
    guidGenerator: () => `n${String((guidCounter += 1)).padStart(11, "0")}`,
  });
}

describe("planFolderInside", () => {
  it("allows normal folders and built-in root contents", () => {
    const state = makeRichDoc();
    expect(planFolderInside(state, "menu________")).toMatchObject({
      ok: true,
      plan: { targetId: "menu________", parentId: "menu________", insertIndex: 5 },
    });
    expect(planFolderInside(state, "ffffffffffff")).toMatchObject({
      ok: true,
      plan: { parentId: "ffffffffffff", insertIndex: 1 },
    });
    for (const builtin of ["menu________", "toolbar_____", "unfiled_____", "mobile______"]) {
      expect(canAddFolderInside(state, builtin)).toBe(true);
    }
  });

  it("rejects missing, non-folder, root, extra-root and stale targets", () => {
    const state = makeRichDoc();
    expect(planFolderInside(state, "missing________")).toMatchObject({
      ok: false,
      error: expect.stringContaining("not found"),
    });
    for (const leaf of ["aaaaaaaaaaaa", "ssssssssssss"]) {
      const planned = planFolderInside(state, leaf);
      expect(planned.ok).toBe(false);
      if (!planned.ok) expect(planned.error).toMatch(/only on folder rows/);
    }
    expect(planFolderInside(state, "root________")).toMatchObject({
      ok: false,
      error: expect.stringContaining("document root"),
    });

    const raw = createValidPlacesDoc();
    const children = raw.children as Record<string, unknown>[];
    children.push(
      makeFolder({
        guid: "tagsfolder12",
        title: "Legacy tags",
        root: "tagsFolder",
        index: 4,
        id: 90,
        children: [
          makeFolder({
            guid: "legacyfld123",
            title: "Legacy child folder",
            index: 0,
            id: 91,
          }),
        ],
      }),
    );
    const extraState = loadDoc(raw);
    for (const target of ["tagsfolder12", "legacyfld123"]) {
      const planned = planFolderInside(extraState, target);
      expect(planned.ok).toBe(false);
      if (!planned.ok) expect(planned.error).toMatch(/read-only/);
    }

    const menu = state.nodes["menu________"];
    const stale: DocumentState = {
      ...state,
      nodes: {
        ...state.nodes,
        menu________: {
          ...menu,
          children: menu.children.filter((id) => id !== "ffffffffffff"),
        },
      },
    };
    const planned = planFolderInside(stale, "ffffffffffff");
    expect(planned.ok).toBe(false);
    if (!planned.ok) expect(planned.error).toMatch(/attached/);
  });

  it("keeps the depth guard as invalid-synthetic-state defense coverage", () => {
    const state = makeRichDoc();
    const nodes = { ...state.nodes };
    const deepIds = Array.from(
      { length: 64 },
      (_, index) => `fold${String(index).padStart(8, "0")}`,
    );
    deepIds.forEach((id, index) => {
      nodes[id] = {
        id,
        kind: "folder",
        parentId: index === 0 ? "menu________" : deepIds[index - 1],
        children: index === deepIds.length - 1 ? [] : [deepIds[index + 1]],
        raw: {},
      };
    });
    const menu = nodes["menu________"];
    nodes["menu________"] = { ...menu, children: [...menu.children, deepIds[0]] };
    const invalid = { ...state, nodes };
    const target = deepIds[deepIds.length - 1];
    const planned = planFolderInside(invalid, target);
    expect(planned.ok).toBe(false);
    if (!planned.ok) expect(planned.error).toMatch(/maximum tree depth/);
    expect(canAddFolderInside(invalid, target)).toBe(false);
  });
});

describe("insertFolderInside", () => {
  it("appends a canonical empty folder with exact fields and save normalization", () => {
    const state = makeRichDoc();
    const originalChildren = [...state.nodes["menu________"].children];
    const result = insertFolderInside(state, "menu________", makeEnv(state));
    expect(result.ok).toBe(true);
    expect(result.changed).toBe(true);
    if (!result.ok) return;

    const id = result.insertedIds?.[0];
    expect(id).toBe("n00000000001");
    expect(result.destinationParentId).toBe("menu________");
    expect(result.state.nodes["menu________"].children).toEqual([
      ...originalChildren,
      id,
    ]);
    const created = result.state.nodes[id!];
    expect(created).toMatchObject({
      id,
      kind: "folder",
      parentId: "menu________",
      children: [],
    });
    expect(Object.keys(created.raw)).toEqual([
      "guid",
      "title",
      "index",
      "dateAdded",
      "lastModified",
      "id",
      "typeCode",
      "type",
    ]);
    expect(created.raw).toEqual({
      guid: id,
      title: "New folder",
      index: originalChildren.length,
      dateAdded: 7000,
      lastModified: 7000,
      id: state.nextId,
      typeCode: 2,
      type: "text/x-moz-place-container",
    });
    expect(result.state.nodes["menu________"].raw.lastModified).toBe(7000);
    expect(result.state.nodes["aaaaaaaaaaaa"]).toBe(state.nodes["aaaaaaaaaaaa"]);
    expect(result.state.nodes["ssssssssssss"].raw.lastModified).toBe(1000);
    expect(result.state.nextId).toBe(state.nextId + 1);
    expect(result.state.dirty).toBe(true);

    expect(state.nodes["menu________"].children).toEqual(originalChildren);
    expect(state.nodes[id!]).toBeUndefined();
    expect(state.nextId).not.toBe(result.state.nextId);

    const prepared = prepareSave(result.state);
    expect(prepared.ok).toBe(true);
    const menu = findChild(prepared.candidate, "menu________")!;
    const children = menu.children as Record<string, unknown>[];
    expect(children.map((child) => child.index)).toEqual([0, 1, 2, 3, 4, 5]);
    const saved = children[5];
    expect(Object.keys(saved)).toEqual([
      "guid",
      "title",
      "index",
      "dateAdded",
      "lastModified",
      "id",
      "typeCode",
      "type",
    ]);
    expect(saved).toMatchObject({
      guid: id,
      title: "New folder",
      index: 5,
      id: state.nextId,
      typeCode: 2,
      type: "text/x-moz-place-container",
    });
    expect(Object.prototype.hasOwnProperty.call(saved, "children")).toBe(false);
  });

  it("allows duplicate default titles and appends into empty and nonempty folders", () => {
    const raw = createRichPlacesDoc();
    const menu = findChild(raw, "menu________")!;
    (menu.children as Record<string, unknown>[]).push(
      makeFolder({
        guid: "emptyfolder1",
        title: "Empty",
        index: 5,
        id: 19,
      }),
    );
    const state = loadDoc(raw);
    const env = makeEnv(state);
    const first = insertFolderInside(state, "menu________", env);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = insertFolderInside(first.state, "menu________", env);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    const createdA = first.state.nodes[first.insertedIds![0]];
    const createdB = second.state.nodes[second.insertedIds![0]];
    expect(createdA.raw.title).toBe("New folder");
    expect(createdB.raw.title).toBe("New folder");
    expect(second.state.nodes["menu________"].children.slice(-2)).toEqual([
      createdA.id,
      createdB.id,
    ]);

    const nested = insertFolderInside(state, "emptyfolder1", makeEnv(state));
    expect(nested.ok).toBe(true);
    if (!nested.ok) return;
    expect(nested.state.nodes["emptyfolder1"].children).toEqual([
      nested.insertedIds![0],
    ]);
    expect(nested.state.nodes[nested.insertedIds![0]].raw.index).toBe(0);

    const nonempty = insertFolderInside(state, "ffffffffffff", makeEnv(state));
    expect(nonempty.ok).toBe(true);
    if (!nonempty.ok) return;
    expect(nonempty.state.nodes["ffffffffffff"].children).toEqual([
      "cccccccccccc",
      nonempty.insertedIds![0],
    ]);
    expect(nonempty.state.nodes[nonempty.insertedIds![0]].raw.index).toBe(1);
  });

  it("clamps the parent timestamp while preserving sibling fields and timestamps", () => {
    const state = makeRichDoc();
    const result = insertFolderInside(state, "menu________", makeEnv(state, 500));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.nodes["menu________"].raw.lastModified).toBe(1000);
    expect(result.state.nodes["menu________"].raw.dateAdded).toBe(1000);
    const created = result.state.nodes[result.insertedIds![0]];
    expect(created.raw.dateAdded).toBe(500);
    expect(created.raw.lastModified).toBe(500);
    for (const sibling of ["aaaaaaaaaaaa", "ssssssssssss", "bbbbbbbbbbbb", "ffffffffffff", "dddddddddddd"]) {
      expect(result.state.nodes[sibling]).toBe(state.nodes[sibling]);
    }
  });

  it("rejects invalid targets without changing state", () => {
    const state = makeRichDoc();
    for (const target of ["missing________", "aaaaaaaaaaaa", "root________"]) {
      const result = insertFolderInside(state, target, makeEnv(state));
      expect(result.ok).toBe(false);
      expect(result.state).toBe(state);
      expect(result.changed).toBe(false);
    }
  });

  it("converts timestamp, GUID and ID failures and exhaustion to atomic failures", () => {
    const state = makeRichDoc();
    const nowFailure: OperationEnv = {
      now: () => {
        throw new Error("clock unavailable");
      },
      newGuid: () => "n00000000001",
      allocId: createIdAllocator(state.nextId),
    };
    const nowResult = insertFolderInside(state, "menu________", nowFailure);
    expect(nowResult.ok).toBe(false);
    expect(nowResult.state).toBe(state);

    const invalidNow = insertFolderInside(state, "menu________", {
      ...makeEnv(state),
      now: () => -1,
    });
    expect(invalidNow.ok).toBe(false);
    expect(invalidNow.state).toBe(state);

    const guidFailure: OperationEnv = {
      now: () => 7000,
      newGuid: () => {
        throw new Error("crypto unavailable");
      },
      allocId: createIdAllocator(state.nextId),
    };
    const guidResult = insertFolderInside(state, "menu________", guidFailure);
    expect(guidResult.ok).toBe(false);
    expect(guidResult.state).toBe(state);
    expect(guidResult.state.nextId).toBe(state.nextId);

    const idFailure: OperationEnv = {
      now: () => 7000,
      newGuid: () => "n00000000001",
      allocId: () => {
        throw new Error("id space exhausted");
      },
    };
    const idResult = insertFolderInside(state, "menu________", idFailure);
    expect(idResult.ok).toBe(false);
    expect(idResult.state).toBe(state);

    const atLimit = { ...state, nextId: Number.MAX_SAFE_INTEGER };
    const limitResult = insertFolderInside(atLimit, "menu________", makeEnv(atLimit));
    expect(limitResult.ok).toBe(false);
    expect(limitResult.state).toBe(atLimit);
    expect(limitResult.state.nextId).toBe(Number.MAX_SAFE_INTEGER);
  });
});
