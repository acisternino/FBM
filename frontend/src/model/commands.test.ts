import { describe, expect, it } from "vitest";
import { createAppStore, isAppDirty } from "./store";
import { dispatchCommand, isCommandEnabled } from "./commands";
import { createFakeFileProvider } from "../platform/fake";
import {
  createValidPlacesDoc,
  cloneJson,
  findChild,
} from "../schema/places/fixtures/builders";
import { MINIMAL_PLACES_BACKUP, MINIMAL_PLACES_BACKUP_JSON } from "../schema/places/fixtures/minimal";

async function openMinimalStore() {
  const store = createAppStore(
    createFakeFileProvider({ sampleContent: MINIMAL_PLACES_BACKUP_JSON }),
  );
  await store.getState().openFile();
  store.getState().toggleExpanded("left", "menu________");
  return store;
}

describe("clipboard and history command availability", () => {
  it("gates cut/copy/paste/undo/redo on document, selection, cursor and clipboard state", async () => {
    const store = createAppStore(createFakeFileProvider());
    expect(isCommandEnabled("clipboard.cut", store.getState())).toBe(false);
    expect(isCommandEnabled("clipboard.copy", store.getState())).toBe(false);
    expect(isCommandEnabled("clipboard.paste", store.getState())).toBe(false);
    expect(isCommandEnabled("history.undo", store.getState())).toBe(false);
    expect(isCommandEnabled("history.redo", store.getState())).toBe(false);
    expect(isCommandEnabled("contextMenu.open", store.getState())).toBe(false);

    await store.getState().openFile();
    expect(isCommandEnabled("clipboard.cut", store.getState())).toBe(false);
    expect(isCommandEnabled("clipboard.copy", store.getState())).toBe(false);
    expect(isCommandEnabled("clipboard.paste", store.getState())).toBe(false);

    // Built-in-only selections disable cut/copy; mixed selection uses payload.
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "menu________");
    expect(isCommandEnabled("clipboard.cut", store.getState())).toBe(false);
    expect(isCommandEnabled("clipboard.copy", store.getState())).toBe(false);
    store.getState().selectRow("left", "sep_________", { toggle: true });
    expect(isCommandEnabled("clipboard.cut", store.getState())).toBe(true);
    expect(isCommandEnabled("clipboard.copy", store.getState())).toBe(true);
    expect(isCommandEnabled("clipboard.paste", store.getState())).toBe(false); // empty clipboard

    // Copy enables paste for a valid cursor target and keeps working after paste.
    store.getState().selectRow("left", "KqtHyRpn9LM4");
    expect(dispatchCommand("clipboard.copy", store)).toBe(true);
    expect(store.getState().clipboard.mode).toBe("copy");
    expect(store.getState().status?.text).toBe("Copied 1 item");
    expect(isCommandEnabled("clipboard.paste", store.getState())).toBe(true);

    store.getState().selectRow("left", "unfiled_____");
    expect(dispatchCommand("clipboard.paste", store)).toBe(true);
    expect(store.getState().status?.text).toBe("Pasted 1 item");
    expect(store.getState().clipboard.mode).toBe("copy");
    expect(isCommandEnabled("clipboard.paste", store.getState())).toBe(true);
    expect(isCommandEnabled("history.undo", store.getState())).toBe(true);
    expect(isCommandEnabled("history.redo", store.getState())).toBe(false);
    expect(isAppDirty(store.getState())).toBe(true);

    expect(dispatchCommand("history.undo", store)).toBe(true);
    expect(store.getState().status?.text).toBe("Undo: Paste");
    expect(isCommandEnabled("history.undo", store.getState())).toBe(false);
    expect(isCommandEnabled("history.redo", store.getState())).toBe(true);
    expect(isAppDirty(store.getState())).toBe(false);

    expect(dispatchCommand("history.redo", store)).toBe(true);
    expect(store.getState().status?.text).toBe("Redo: Paste");
    expect(isCommandEnabled("history.redo", store.getState())).toBe(false);
    expect(isAppDirty(store.getState())).toBe(true);
  });

  it("enables the context-menu command only on focused folder rows", async () => {
    const store = await openMinimalStore();
    expect(isCommandEnabled("contextMenu.open", store.getState())).toBe(false);
    store.getState().selectRow("left", "sep_________");
    expect(isCommandEnabled("contextMenu.open", store.getState())).toBe(false);
    store.getState().selectRow("left", "menu________");
    expect(isCommandEnabled("contextMenu.open", store.getState())).toBe(true);
    expect(dispatchCommand("contextMenu.open", store)).toBe(true);
    expect(store.getState().contextMenu).toMatchObject({
      paneId: "left",
      targetId: "menu________",
      source: "keyboard",
      position: null,
    });
    store.getState().closeContextMenu();
    expect(store.getState().contextMenu).toBeNull();
  });

  it("gates file.save on dirty/valid/non-pending documents and dispatches saveDocument", async () => {
    const provider = createFakeFileProvider();
    const store = createAppStore(provider);
    await store.getState().openFile();
    store.getState().toggleExpanded("left", "menu________");
    store.getState().selectRow("left", "KqtHyRpn9LM4");
    expect(isCommandEnabled("file.save", store.getState())).toBe(false);
    expect(isCommandEnabled("file.saveAs", store.getState())).toBe(true);

    store.getState().editNodeField("KqtHyRpn9LM4", "title", "Edited");
    expect(isCommandEnabled("file.save", store.getState())).toBe(true);
    store.getState().setPendingEditorError({
      nodeId: "KqtHyRpn9LM4",
      field: "title",
      error: "invalid",
    });
    expect(isCommandEnabled("file.save", store.getState())).toBe(false);
    expect(isCommandEnabled("file.saveAs", store.getState())).toBe(false);
    store.getState().setPendingEditorError(null);

    let calls = 0;
    provider.saveDocument = async (request) => {
      calls += 1;
      return {
        saved: {
          path: request.path,
          fingerprint: {
            size: request.content.length,
            mtime: "2026-12-26T12:30:00Z",
            sha256: "a".repeat(64),
          },
        },
      };
    };
    expect(dispatchCommand("file.save", store)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toBe(1);
    expect(isAppDirty(store.getState())).toBe(false);
    expect(isCommandEnabled("file.save", store.getState())).toBe(false);
    expect(isCommandEnabled("file.saveAs", store.getState())).toBe(true);
  });

  it("enables repair undo/redo while structural and save commands stay blocked", async () => {
    const doc = cloneJson(createValidPlacesDoc()) as Record<string, unknown>;
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    delete bm.guid;
    bm.uri = "not a uri";
    const store = createAppStore(createFakeFileProvider());
    store.getState().loadOpenedFile({
      path: "/virtual/broken.json",
      content: JSON.stringify(doc),
      fingerprint: { size: 1, mtime: "2026-12-26T12:00:00Z", sha256: "0".repeat(64) },
    });
    expect(store.getState().repair).not.toBeNull();
    expect(isCommandEnabled("history.undo", store.getState())).toBe(false);
    expect(isCommandEnabled("history.redo", store.getState())).toBe(false);
    expect(isCommandEnabled("file.save", store.getState())).toBe(false);
    expect(isCommandEnabled("file.saveAs", store.getState())).toBe(false);
    expect(isCommandEnabled("clipboard.cut", store.getState())).toBe(false);
    expect(isCommandEnabled("clipboard.copy", store.getState())).toBe(false);
    expect(isCommandEnabled("clipboard.paste", store.getState())).toBe(false);
    expect(isCommandEnabled("contextMenu.open", store.getState())).toBe(false);

    const offer = store
      .getState()
      .repair!.validation.repairOffers.find((item) => item.kind === "synthesize-missing-guid")!;
    expect(store.getState().applyRepairOffer(offer.id)).toBe(true);
    // Still one invalid-uri error, so repair mode remains active with undo history.
    expect(store.getState().repair).not.toBeNull();
    expect(isCommandEnabled("history.undo", store.getState())).toBe(true);
    expect(isCommandEnabled("history.redo", store.getState())).toBe(false);
    expect(dispatchCommand("history.undo", store)).toBe(true);
    expect(store.getState().status?.text).toMatch(/^Undo:/);
    expect(isCommandEnabled("history.undo", store.getState())).toBe(false);
    expect(isCommandEnabled("history.redo", store.getState())).toBe(true);
    expect(dispatchCommand("history.redo", store)).toBe(true);
    expect(store.getState().status?.text).toMatch(/^Redo:/);
    expect(isCommandEnabled("file.saveAs", store.getState())).toBe(false);
    expect(isCommandEnabled("clipboard.cut", store.getState())).toBe(false);
  });

  it("disables paste with no cursor, stale cut clipboard or repair mode", async () => {
    const store = await openMinimalStore();
    store.getState().selectRow("left", "KqtHyRpn9LM4");
    store.getState().copySelection();
    expect(isCommandEnabled("clipboard.paste", store.getState())).toBe(true);

    // No cursor row means no cursor-based paste target.
    const withClipboard = store.getState();
    store.setState({
      view: {
        ...withClipboard.view,
        panes: {
          ...withClipboard.view.panes,
          left: { ...withClipboard.view.panes.left, cursorId: null },
        },
      },
    });
    expect(isCommandEnabled("clipboard.paste", store.getState())).toBe(false);
    store.setState({ view: withClipboard.view });
    expect(isCommandEnabled("clipboard.paste", store.getState())).toBe(true);

    // Stale cut entry (node exists, recorded parent mismatches) disables paste.
    store.setState({
      clipboard: {
        mode: "cut",
        entries: [{ id: "KqtHyRpn9LM4", parentId: "toolbar_____" }],
      },
    });
    expect(isCommandEnabled("clipboard.paste", store.getState())).toBe(false);

    // Repair documents have no editable history or clipboard commands.
    const broken = cloneJson(createValidPlacesDoc()) as Record<string, unknown>;
    const menu = findChild(broken, "menu________")!;
    delete ((menu.children as Record<string, unknown>[])[0]).guid;
    store.getState().loadOpenedFile({
      path: "/virtual/broken.json",
      content: JSON.stringify(broken),
      fingerprint: { size: 1, mtime: "2026-12-26T12:00:00Z", sha256: "0".repeat(64) },
    });
    expect(store.getState().repair).not.toBeNull();
    expect(isCommandEnabled("clipboard.cut", store.getState())).toBe(false);
    expect(isCommandEnabled("clipboard.copy", store.getState())).toBe(false);
    expect(isCommandEnabled("clipboard.paste", store.getState())).toBe(false);
    expect(isCommandEnabled("history.undo", store.getState())).toBe(false);
    expect(isCommandEnabled("history.redo", store.getState())).toBe(false);
    expect(MINIMAL_PLACES_BACKUP.root).toBe("placesRoot");
  });
});

describe("preferences command", () => {
  it("is always enabled and opens/closes the preferences dialog", () => {
    const store = createAppStore(createFakeFileProvider());
    expect(isCommandEnabled("preferences.open", store.getState())).toBe(true);
    expect(store.getState().preferencesOpen).toBe(false);
    expect(dispatchCommand("preferences.open", store)).toBe(true);
    expect(store.getState().preferencesOpen).toBe(true);
    store.getState().closePreferences();
    expect(store.getState().preferencesOpen).toBe(false);
    expect(isCommandEnabled("preferences.open", store.getState())).toBe(true);
  });
});
