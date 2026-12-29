import { describe, expect, it } from "vitest";
import type { DocumentState } from "./types";
import { getOpenInFirefoxError } from "./openInFirefox";
import { loadPlacesBackup } from "../schema/places/adapter";
import { createValidPlacesDoc } from "../schema/places/fixtures/builders";

function makeDoc(): DocumentState {
  const loaded = loadPlacesBackup(JSON.stringify(createValidPlacesDoc()));
  if (loaded.status !== "ok") throw new Error("fixture should be valid");
  return loaded.document;
}

describe("getOpenInFirefoxError", () => {
  it("requires an existing bookmark with a supported committed URI", () => {
    const doc = makeDoc();
    expect(getOpenInFirefoxError(null, "aaaaaaaaaaaa", null, null)).toMatch(/No editable/);
    expect(getOpenInFirefoxError(doc, "missing____________", null, null)).toMatch(/not found/);
    expect(getOpenInFirefoxError(doc, "menu________", null, null)).toMatch(/Only bookmarks/);
    expect(getOpenInFirefoxError(doc, "aaaaaaaaaaaa", null, null)).toBeNull();

    doc.nodes["aaaaaaaaaaaa"].raw.uri = "javascript:alert(1)";
    expect(getOpenInFirefoxError(doc, "aaaaaaaaaaaa", null, null)).toMatch(/not supported/);
    doc.nodes["aaaaaaaaaaaa"].raw.uri = "place:parent=menu________&queryType=1";
    expect(getOpenInFirefoxError(doc, "aaaaaaaaaaaa", null, null)).toMatch(/smart queries are not supported/);
  });

  it("gates only a pending URI draft/error belonging to the target", () => {
    const doc = makeDoc();
    const target = { nodeId: "aaaaaaaaaaaa", field: "uri" };
    expect(getOpenInFirefoxError(doc, "aaaaaaaaaaaa", target, null)).toMatch(/pending URI/);
    expect(getOpenInFirefoxError(doc, "aaaaaaaaaaaa", null, target)).toMatch(/pending URI/);

    for (const field of ["title", "tags"]) {
      const pending = { nodeId: "aaaaaaaaaaaa", field };
      expect(getOpenInFirefoxError(doc, "aaaaaaaaaaaa", pending, null)).toBeNull();
      expect(getOpenInFirefoxError(doc, "aaaaaaaaaaaa", null, pending)).toBeNull();
    }
    const otherNode = { nodeId: "bbbbbbbbbbbb", field: "uri" };
    expect(getOpenInFirefoxError(doc, "aaaaaaaaaaaa", otherNode, null)).toBeNull();
    expect(getOpenInFirefoxError(doc, "aaaaaaaaaaaa", null, otherNode)).toBeNull();
  });
});
