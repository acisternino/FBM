import { describe, expect, it } from "vitest";
import type { OperationEnv } from "../../model/types";
import { createFolder } from "./folder";
import { createIdAllocator, createOperationEnv } from "./identity";

function makeEnv(now = 7000, nextId = 42, guid = "n00000000001"): OperationEnv {
  return createOperationEnv({
    now: () => now,
    nextId,
    guidGenerator: () => guid,
  });
}

describe("createFolder", () => {
  it("creates the canonical empty folder shape with deterministic key order", () => {
    const takenGuids = new Set<string>(["aaaaaaaaaaaa"]);
    const takenIds = new Set<number>([10]);
    const created = createFolder(
      5,
      7000,
      makeEnv(7000, 42, "n00000000001"),
      takenGuids,
      takenIds,
      42,
    );
    expect(created).not.toBeNull();
    expect(created!.guid).toBe("n00000000001");
    expect(created!.nextHighWater).toBe(43);
    expect(Object.keys(created!.raw)).toEqual([
      "guid",
      "title",
      "index",
      "dateAdded",
      "lastModified",
      "id",
      "typeCode",
      "type",
    ]);
    expect(created!.raw).toEqual({
      guid: "n00000000001",
      title: "New folder",
      index: 5,
      dateAdded: 7000,
      lastModified: 7000,
      id: 42,
      typeCode: 2,
      type: "text/x-moz-place-container",
    });
    expect(Object.prototype.hasOwnProperty.call(created!.raw, "children")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(created!.raw, "root")).toBe(false);
    expect(takenGuids.has("n00000000001")).toBe(true);
    expect(takenIds.has(42)).toBe(true);
  });

  it("rejects invalid index/timestamp arguments before allocating identities", () => {
    const takenGuids = new Set<string>();
    const takenIds = new Set<number>();
    let called = false;
    const env: OperationEnv = {
      now: () => {
        called = true;
        return 7000;
      },
      newGuid: () => {
        called = true;
        return "n00000000001";
      },
      allocId: () => {
        called = true;
        return 42;
      },
    };
    expect(createFolder(-1, 7000, env, takenGuids, takenIds, 42)).toBeNull();
    expect(createFolder(1.5, 7000, env, takenGuids, takenIds, 42)).toBeNull();
    expect(createFolder(0, -1, env, takenGuids, takenIds, 42)).toBeNull();
    expect(createFolder(0, 1.5, env, takenGuids, takenIds, 42)).toBeNull();
    expect(called).toBe(false);
    expect(takenGuids.size).toBe(0);
    expect(takenIds.size).toBe(0);
  });

  it("retries collisions and treats thrown GUID/ID failures atomically", () => {
    const guids = ["takenaaaaaaa", "n00000000001"];
    let guidIndex = 0;
    let idCalls = 0;
    const env: OperationEnv = {
      now: () => 7000,
      newGuid: () => guids[guidIndex++] ?? "n00000000002",
      allocId: () => {
        idCalls += 1;
        return idCalls === 1 ? 42 : 42;
      },
    };
    const takenGuids = new Set(["takenaaaaaaa"]);
    const takenIds = new Set<number>();
    const created = createFolder(0, 7000, env, takenGuids, takenIds, 42);
    expect(created?.guid).toBe("n00000000001");
    expect(created?.raw.id).toBe(42);

    const guidTaken = new Set(["takenaaaaaaa"]);
    const idTaken = new Set<number>();
    const guidFailure: OperationEnv = {
      now: () => 7000,
      newGuid: () => {
        throw new Error("crypto unavailable");
      },
      allocId: createIdAllocator(42),
    };
    expect(createFolder(0, 7000, guidFailure, guidTaken, idTaken, 42)).toBeNull();
    expect(guidTaken).toEqual(new Set(["takenaaaaaaa"]));
    expect(idTaken.size).toBe(0);

    const idFailureTaken = new Set<string>();
    const idFailureIds = new Set<number>();
    const idFailure: OperationEnv = {
      now: () => 7000,
      newGuid: () => "n00000000001",
      allocId: () => {
        throw new Error("id space exhausted");
      },
    };
    expect(createFolder(0, 7000, idFailure, idFailureTaken, idFailureIds, 42)).toBeNull();
    expect(idFailureTaken.size).toBe(0);
    expect(idFailureIds.size).toBe(0);
  });
});
