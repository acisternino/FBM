import { describe, expect, it } from "vitest";
import { findPlaceReferenceIds as findViaAdapter } from "./adapter";
import { findPlaceReferenceIds, rewritePlaceUri } from "./references";

const GUID_A = "aaaaaaaaaaaa";
const GUID_B = "bbbbbbbbbbbb";
const GUID_C = "cccccccccccc";
const GUID_D = "dddddddddddd";

describe("findPlaceReferenceIds", () => {
  it("matches case-insensitive place prefixes, optional ?, and & parameters", () => {
    const removed = new Set([GUID_A, GUID_C]);
    expect(
      findPlaceReferenceIds(
        "PLACE:parent=aaaaaaaaaaaa&queryType=1&parent=cccccccccccc",
        removed,
      ),
    ).toEqual([GUID_A, GUID_C]);
    expect(findPlaceReferenceIds("Place:?sort=8&parent=aaaaaaaaaaaa", removed)).toEqual([
      GUID_A,
    ]);
    expect(findPlaceReferenceIds("place:prefix?parent=aaaaaaaaaaaa", removed)).toEqual([
      GUID_A,
    ]);
  });

  it("uses the first = and exact case-sensitive parent keys and undecoded values", () => {
    const removed = new Set([GUID_A]);
    const nonMatches = [
      "https://example.com/?parent=aaaaaaaaaaaa",
      "place:Parent=aaaaaaaaaaaa",
      "place:PARENT=aaaaaaaaaaaa",
      "place:parent",
      "place:=parent=aaaaaaaaaaaa",
      "place:other=aaaaaaaaaaaa",
      "place:parent=AAAAAAAAAAAA",
      "place:parent=%61aaaaaaaaaaa",
      "place:parent=aaaaaaaaaaaa%20",
      "place:parent=aaaaaaaaaaaa=extra",
    ];
    for (const uri of nonMatches) {
      expect(findPlaceReferenceIds(uri, removed), uri).toEqual([]);
    }

    const valueWithEquals = `${GUID_A}=extra`;
    expect(
      findPlaceReferenceIds(`place:parent=${valueWithEquals}`, new Set([valueWithEquals])),
    ).toEqual([valueWithEquals]);
  });

  it("returns every matching parameter in query order, including repeated guids", () => {
    const removed = new Set([GUID_A, GUID_C]);
    expect(
      findPlaceReferenceIds(
        "place:parent=cccccccccccc&parent=aaaaaaaaaaaa&parent=cccccccccccc",
        removed,
      ),
    ).toEqual([GUID_C, GUID_A, GUID_C]);
    expect(findPlaceReferenceIds("place:parent=aaaaaaaaaaaa", new Set())).toEqual([]);
  });

  it("has detection/copy parity across matching and non-matching URI forms", () => {
    const guidMap = new Map([
      [GUID_A, GUID_B],
      [GUID_C, GUID_D],
    ]);
    const removed = new Set(guidMap.keys());
    const cases = [
      {
        uri: "place:parent=aaaaaaaaaaaa&parent=cccccccccccc",
        matches: [GUID_A, GUID_C],
        rewritten: "place:parent=bbbbbbbbbbbb&parent=dddddddddddd",
      },
      {
        uri: "PLACE:?x=1&parent=aaaaaaaaaaaa",
        matches: [GUID_A],
        rewritten: "PLACE:?x=1&parent=bbbbbbbbbbbb",
      },
      {
        uri: "place:prefix?parent=aaaaaaaaaaaa",
        matches: [GUID_A],
        rewritten: "place:prefix?parent=bbbbbbbbbbbb",
      },
      {
        uri: "place:Parent=aaaaaaaaaaaa&parent=AAAAAAAAAAAA",
        matches: [],
        rewritten: "place:Parent=aaaaaaaaaaaa&parent=AAAAAAAAAAAA",
      },
      {
        uri: "place:parent=%61aaaaaaaaaaa",
        matches: [],
        rewritten: "place:parent=%61aaaaaaaaaaa",
      },
      {
        uri: "https://example.com/?parent=aaaaaaaaaaaa",
        matches: [],
        rewritten: "https://example.com/?parent=aaaaaaaaaaaa",
      },
    ];
    for (const testCase of cases) {
      expect(findPlaceReferenceIds(testCase.uri, removed), testCase.uri).toEqual(
        testCase.matches,
      );
      expect(rewritePlaceUri(testCase.uri, guidMap), testCase.uri).toBe(testCase.rewritten);
    }
  });

  it("is re-exported through the Places schema adapter", () => {
    expect(findViaAdapter).toBe(findPlaceReferenceIds);
  });
});
