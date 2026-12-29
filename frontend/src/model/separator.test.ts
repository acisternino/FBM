import { describe, expect, it } from "vitest";
import type { DocumentState, OperationEnv } from "./types";
import { insertSeparatorBelow } from "./operations";
import { canAddSeparatorBelow, planSeparatorBelow } from "./separator";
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
  makeBookmark,
  makeFolder,
  makeOpaque,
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

describe("insertSeparatorBelow", () => {
  it("inserts a canonical separator below a bookmark with exact fields and save normalization", () => {
    const state = makeRichDoc();
    const originalChildren = [...state.nodes["menu________"].children];
    const result = insertSeparatorBelow(state, "aaaaaaaaaaaa", makeEnv(state));
    expect(result.ok).toBe(true);
    expect(result.changed).toBe(true);
    if (!result.ok) return;

    const id = result.insertedIds?.[0];
    expect(id).toBe("n00000000001");
    expect(result.destinationParentId).toBe("menu________");
    expect(result.state.nodes["menu________"].children).toEqual([
      "aaaaaaaaaaaa",
      id,
      "ssssssssssss",
      "bbbbbbbbbbbb",
      "ffffffffffff",
      "dddddddddddd",
    ]);
    const created = result.state.nodes[id!];
    expect(created).toMatchObject({
      id,
      kind: "separator",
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
      title: "",
      index: 1,
      dateAdded: 7000,
      lastModified: 7000,
      id: state.nextId,
      typeCode: 3,
      type: "text/x-moz-place-separator",
    });
    expect(result.state.nodes["menu________"].raw.lastModified).toBe(7000);
    expect(result.state.nodes["aaaaaaaaaaaa"]).toBe(state.nodes["aaaaaaaaaaaa"]);
    expect(result.state.nodes["ssssssssssss"].raw.lastModified).toBe(1000);
    expect(result.state.nextId).toBe(state.nextId + 1);
    expect(result.state.dirty).toBe(true);

    // Source state is untouched.
    expect(state.nodes["menu________"].children).toEqual(originalChildren);
    expect(state.nodes[id!]).toBeUndefined();
    expect(state.nextId).not.toBe(result.state.nextId);

    const prepared = prepareSave(result.state);
    expect(prepared.ok).toBe(true);
    const menu = findChild(prepared.candidate, "menu________")!;
    const children = menu.children as Record<string, unknown>[];
    expect(children.map((child) => child.index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(children[1]).toMatchObject({
      guid: id,
      title: "",
      typeCode: 3,
      type: "text/x-moz-place-separator",
    });
  });

  it("appends at the end and always inserts below an existing separator", () => {
    const state = makeRichDoc();
    const appended = insertSeparatorBelow(state, "dddddddddddd", makeEnv(state));
    expect(appended.ok).toBe(true);
    if (!appended.ok) return;
    const menu = appended.state.nodes["menu________"];
    expect(menu.children[menu.children.length - 1]).toBe(appended.insertedIds?.[0]);
    expect(appended.state.nodes[appended.insertedIds![0]].raw.index).toBe(5);

    const consecutive = insertSeparatorBelow(state, "ssssssssssss", makeEnv(state));
    expect(consecutive.ok).toBe(true);
    if (!consecutive.ok) return;
    expect(consecutive.state.nodes["menu________"].children.slice(0, 4)).toEqual([
      "aaaaaaaaaaaa",
      "ssssssssssss",
      consecutive.insertedIds?.[0],
      "bbbbbbbbbbbb",
    ]);
  });

  it("allows normal folder parents as well as built-in-root contents", () => {
    const state = makeRichDoc();
    const result = insertSeparatorBelow(state, "cccccccccccc", makeEnv(state));
    expect(result.ok).toBe(true);
    expect(result.destinationParentId).toBe("ffffffffffff");
    if (!result.ok) return;
    expect(result.state.nodes["ffffffffffff"].children).toEqual([
      "cccccccccccc",
      result.insertedIds?.[0],
    ]);
    expect(canAddSeparatorBelow(state, "aaaaaaaaaaaa")).toBe(true);
  });

  it("rejects missing, folder, and stale targets without changing state", () => {
    const state = makeRichDoc();
    for (const target of ["missing____________", "menu________"]) {
      const result = insertSeparatorBelow(state, target, makeEnv(state));
      expect(result.ok).toBe(false);
      expect(result.state).toBe(state);
      expect(result.changed).toBe(false);
    }

    const menu = state.nodes["menu________"];
    const stale: DocumentState = {
      ...state,
      nodes: {
        ...state.nodes,
        menu________: {
          ...menu,
          children: menu.children.filter((id) => id !== "aaaaaaaaaaaa"),
        },
      },
    };
    const result = planSeparatorBelow(stale, "aaaaaaaaaaaa");
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("direct child") });
    expect(canAddSeparatorBelow(stale, "aaaaaaaaaaaa")).toBe(false);
  });

  it("rejects targets inside extra root subtrees", () => {
    const raw = createValidPlacesDoc();
    const children = raw.children as Record<string, unknown>[];
    children.push(
      makeFolder({
        guid: "tagsfolder12",
        title: "Legacy tags",
        root: "tagsFolder",
        index: 4,
        id: 90,
        children: [makeBookmark({ guid: "legacybm1234", index: 0, id: 91 })],
      }),
    );
    const state = loadDoc(raw);
    const result = insertSeparatorBelow(state, "legacybm1234", makeEnv(state));
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/read-only/);
    expect(result.state).toBe(state);
  });

  it("rejects a non-folder opaque parent while preserving the original state", () => {
    const raw = createRichPlacesDoc();
    const menu = findChild(raw, "menu________")!;
    const children = menu.children as Record<string, unknown>[];
    children.push(
      makeOpaque({
        guid: "opaqueaaaaaa",
        index: 5,
        id: 19,
        children: [makeBookmark({ guid: "opaquechild1", index: 0, id: 20 })],
      }),
    );
    const state = loadDoc(raw);
    const result = insertSeparatorBelow(state, "opaquechild1", makeEnv(state));
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/not a folder/);
    expect(result.state).toBe(state);
  });

  it("keeps the depth guard as invalid-synthetic-state defense coverage", () => {
    const state = makeRichDoc();
    const nodes = { ...state.nodes };
    const deepIds = Array.from(
      { length: 64 },
      (_, index) => `deep${String(index).padStart(8, "0")}`,
    );
    nodes["toolbar_____"] = {
      ...nodes["toolbar_____"],
      parentId: deepIds[0],
    };
    deepIds.forEach((id, index) => {
      nodes[id] = {
        id,
        kind: "folder",
        parentId: index === deepIds.length - 1 ? "menu________" : deepIds[index + 1],
        children: [],
        raw: {},
      };
    });
    const invalid = { ...state, nodes };
    const result = insertSeparatorBelow(invalid, "eeeeeeeeeeee", makeEnv(invalid));
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/maximum tree depth/);
    expect(result.state).toBe(invalid);
  });

  it("converts GUID and ID allocator exceptions and exhaustion to atomic failures", () => {
    const state = makeRichDoc();
    const guidFailure: OperationEnv = {
      now: () => 7000,
      newGuid: () => {
        throw new Error("crypto unavailable");
      },
      allocId: createIdAllocator(state.nextId),
    };
    const guidResult = insertSeparatorBelow(state, "aaaaaaaaaaaa", guidFailure);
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
    const idResult = insertSeparatorBelow(state, "aaaaaaaaaaaa", idFailure);
    expect(idResult.ok).toBe(false);
    expect(idResult.state).toBe(state);

    const atLimit = { ...state, nextId: Number.MAX_SAFE_INTEGER };
    const limitResult = insertSeparatorBelow(atLimit, "aaaaaaaaaaaa", makeEnv(atLimit));
    expect(limitResult.ok).toBe(false);
    expect(limitResult.state).toBe(atLimit);
    expect(limitResult.state.nextId).toBe(Number.MAX_SAFE_INTEGER);
  });
});
