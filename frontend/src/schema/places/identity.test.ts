import { describe, expect, it } from "vitest";
import { GUID_RE, parseTagCsv, validateFieldEdit } from "./fields";
import { parseRaw } from "./raw";
import {
  createIdAllocator,
  createOperationEnv,
  maxNumericIdFromRaw,
  newGuid,
  nextIdFromRaw,
  regenerateIdentity,
} from "./identity";
import { createValidPlacesDoc, findChild, makeBookmark } from "./fixtures/builders";

describe("identity and field helpers", () => {
  it("generates unique 12-char guids from the allowed alphabet", () => {
    const guids = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      const guid = newGuid(guids);
      expect(guid).toMatch(GUID_RE);
      expect(guids.has(guid)).toBe(false);
      guids.add(guid);
    }
    expect(guids.size).toBe(200);
  });

  it("allocates monotonic IDs without reusing gaps", () => {
    const allocate = createIdAllocator(8150);
    expect([allocate(), allocate(), allocate()]).toEqual([8150, 8151, 8152]);
    const low = createIdAllocator(0);
    expect(low()).toBe(1);
  });

  it("computes high-water nextId from raw occurrences", () => {
    const doc = createValidPlacesDoc();
    const menu = findChild(doc, "menu________")!;
    (menu.children as unknown[]).push(makeBookmark({ guid: "highwater112", index: 1, id: 8149 }));
    const raw = parseRaw(doc);
    expect(maxNumericIdFromRaw(raw)).toBe(8149);
    expect(nextIdFromRaw(raw)).toBe(8150);
  });

  it("creates injectable operation environments and regenerates identities", () => {
    let n = 0;
    const env = createOperationEnv({
      now: () => 1234,
      nextId: 50,
      guidGenerator: () => `z${String((n += 1)).padStart(11, "0")}`,
    });
    expect(env.now()).toBe(1234);
    expect(env.allocId()).toBe(50);
    const taken = { guids: new Set(["z00000000001"]), ids: new Set<number>([50, 51]) };
    const cloned = makeBookmark({ guid: "oldguid12345", id: 10, title: "Keep" });
    const regenerated = regenerateIdentity(cloned, env, taken);
    expect(regenerated.guid).toBe("z00000000002");
    expect(regenerated.id).toBe(52);
    expect(regenerated.title).toBe("Keep");
    const second = regenerateIdentity(cloned, env, taken);
    expect(second.guid).toBe("z00000000003");
    expect(second.id).toBe(53);
    expect(Object.keys(second)[0]).toBe("guid");
  });

  it("validates editable fields and tag CSV canonicalization", () => {
    expect(parseTagCsv("b, a,a").canonical).toBe("a,b");
    expect(parseTagCsv("").hasEmptyToken).toBe(true);
    expect(validateFieldEdit("bookmark", "uri", "https://example.com/").ok).toBe(true);
    expect(validateFieldEdit("bookmark", "uri", "not a uri").ok).toBe(false);
    expect(validateFieldEdit("bookmark", "tags", ["b", "a"]).normalized).toBe("a,b");
    expect(validateFieldEdit("bookmark", "tags", ["a", "a"]).ok).toBe(false);
    expect(validateFieldEdit("folder", "uri", "https://example.com/").ok).toBe(false);
    expect(validateFieldEdit("separator", "title", "x").ok).toBe(false);
    expect(validateFieldEdit("folder", "title", "x", { isBuiltinRoot: true }).ok).toBe(false);
    expect(validateFieldEdit("bookmark", "title", "x".repeat(4097)).warning).toBeTruthy();
  });
});
