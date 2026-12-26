import { describe, expect, it } from "vitest";
import {
  buildNormalizedCandidate,
  loadPlacesBackup,
  prepareSave,
  prescanJson,
  serializeCandidate,
  serializeDocument,
} from "./adapter";
import { MINIMAL_PLACES_BACKUP } from "./fixtures/minimal";
import { createValidPlacesDoc } from "./fixtures/builders";
import type { DocumentState } from "../../model/types";

function loadMinimal(): DocumentState {
  const loaded = loadPlacesBackup(JSON.stringify(MINIMAL_PLACES_BACKUP));
  expect(loaded.status).toBe("ok");
  if (loaded.status !== "ok") throw new Error("minimal fixture failed to load");
  return loaded.document;
}

describe("save serialization formats", () => {
  it("serializes indented (default) and linearized exact strings", () => {
    const candidate = {
      guid: "root________",
      index: 0,
      title: "line1\nline2",
      children: [{ guid: "child_______", index: 0 }],
    };
    expect(serializeCandidate(candidate)).toBe(`${JSON.stringify(candidate, null, 2)}\n`);
    expect(serializeCandidate(candidate, "indented")).toBe(
      `${JSON.stringify(candidate, null, 2)}\n`,
    );

    const linearized = serializeCandidate(candidate, "linearized");
    expect(linearized).toBe(`${JSON.stringify(candidate)}\n`);
    expect(linearized.endsWith("\n")).toBe(true);
    expect(linearized.slice(0, -1)).not.toContain("\n");
    expect(linearized).toContain('"title":"line1\\nline2"');
    expect(JSON.parse(linearized)).toEqual(candidate);
  });

  it("produces the same normalized candidate in both formats and passes prescan", () => {
    const doc = loadMinimal();
    const candidate = buildNormalizedCandidate(doc);
    expect(serializeDocument(doc)).toBe(serializeCandidate(candidate));
    expect(serializeDocument(doc, "indented")).toBe(`${JSON.stringify(candidate, null, 2)}\n`);
    expect(serializeDocument(doc, "linearized")).toBe(`${JSON.stringify(candidate)}\n`);

    const indented = prepareSave(doc);
    const linearized = prepareSave(doc, "linearized");
    expect(indented.ok).toBe(true);
    expect(linearized.ok).toBe(true);
    expect(indented.candidate).toEqual(linearized.candidate);
    expect(indented.text).toBe(`${JSON.stringify(candidate, null, 2)}\n`);
    expect(indented.text.split("\n")[1]).toBe('  "guid": "root________",');
    expect(linearized.text).toBe(`${JSON.stringify(candidate)}\n`);
    expect(linearized.text.endsWith("\n")).toBe(true);
    expect(linearized.text.slice(0, -1)).not.toContain("\n");
    expect(JSON.parse(linearized.text)).toEqual(candidate);
    expect(prescanJson(linearized.text).ok).toBe(true);
    expect(indented.prescan?.ok).toBe(true);
    expect(linearized.prescan?.ok).toBe(true);

    const reloaded = loadPlacesBackup(linearized.text);
    expect(reloaded.status).toBe("ok");
    if (reloaded.status === "ok") {
      expect(Object.keys(reloaded.document.nodes)).toEqual(
        Object.keys(doc.nodes),
      );
      expect(serializeDocument(reloaded.document, "linearized")).toBe(linearized.text);
    }
  });

  it("still blocks both formats on candidate validation errors", () => {
    const doc = loadMinimal();
    const bad: DocumentState = {
      ...doc,
      nodes: {
        ...doc.nodes,
        root________: {
          ...doc.nodes[doc.rootId],
          raw: { ...doc.nodes[doc.rootId].raw, title: 42 },
        },
      },
    };
    const indented = prepareSave(bad);
    const linearized = prepareSave(bad, "linearized");
    expect(indented.ok).toBe(false);
    expect(linearized.ok).toBe(false);
    expect(indented.text).toBe("");
    expect(linearized.text).toBe("");
    expect(
      linearized.validation.errors.some((error) => error.code === "invalid-title"),
    ).toBe(true);
  });

  it("preserves unknown fields and normalized indexes in linearized output", () => {
    const raw = createValidPlacesDoc() as Record<string, unknown>;
    const menu = (raw.children as Record<string, unknown>[]).find(
      (child) => child.guid === "menu________",
    )!;
    const bookmark = (menu.children as Record<string, unknown>[])[0];
    bookmark.unknownField = { keep: "& < > 😀", nested: [1, 2, 3] };
    const rootChildren = raw.children as Record<string, unknown>[];
    rootChildren.forEach((child, index) => {
      child.index = index === 2 ? 3 : index === 3 ? 4 : index;
    });
    const loaded = loadPlacesBackup(JSON.stringify(raw));
    expect(loaded.status).toBe("ok");
    if (loaded.status !== "ok") return;
    const prepared = prepareSave(loaded.document, "linearized");
    expect(prepared.ok).toBe(true);
    expect(prepared.text.slice(0, -1)).not.toContain("\n");
    const parsed = JSON.parse(prepared.text) as Record<string, unknown>;
    const parsedRootChildren = parsed.children as Record<string, unknown>[];
    expect(parsedRootChildren.map((child) => child.index)).toEqual([0, 1, 2, 3]);
    const parsedMenu = parsedRootChildren.find(
      (child) => child.guid === "menu________",
    )!;
    expect((parsedMenu.children as Record<string, unknown>[])[0].unknownField).toEqual({
      keep: "& < > 😀",
      nested: [1, 2, 3],
    });
  });
});
