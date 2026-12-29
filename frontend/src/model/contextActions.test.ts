import { describe, expect, it } from "vitest";
import { createAppStore, isAppDirty } from "./store";
import {
  createFakeFileProvider,
  FAKE_SAMPLE_PATH,
  type FakeFileProvider,
} from "../platform/fake";
import { isMacPlatform } from "../keys/platform";
import {
  createRichPlacesDoc,
  createValidPlacesDoc,
  findChild,
} from "../schema/places/fixtures/builders";

async function openRichStore(provider: FakeFileProvider) {
  const store = createAppStore(provider);
  await store.getState().openFile();
  store.getState().toggleExpanded("left", "menu________");
  store.getState().toggleExpanded("right", "menu________");
  return store;
}

function richProvider() {
  return createFakeFileProvider({ sampleContent: JSON.stringify(createRichPlacesDoc()) });
}

function openedFile(content: string, path: string) {
  return {
    path,
    content,
    fingerprint: { size: content.length, mtime: "2026-12-26T12:00:00Z", sha256: "0".repeat(64) },
  };
}

function deferredVoid() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe("Open in Firefox store action", () => {
  it("launches the clicked committed URI without document/history/selection changes", async () => {
    const provider = richProvider();
    const store = await openRichStore(provider);
    store.getState().selectRow("left", "bbbbbbbbbbbb");
    store.getState().selectRow("right", "dddddddddddd");
    const history = store.getState().history;
    const leftSelection = store.getState().view.panes.left.selection;
    const rightSelection = store.getState().view.panes.right.selection;
    expect(store.getState().view.activePane).toBe("right");
    expect(store.getState().openContextMenu("left", "aaaaaaaaaaaa", { x: 10, y: 20 })).toBe(true);
    expect(store.getState().view.activePane).toBe("right");

    await expect(store.getState().openInFirefox("left", "aaaaaaaaaaaa")).resolves.toBe(true);
    expect(provider.debug.firefoxOpened).toEqual(["https://example.com/zebra"]);
    const state = store.getState();
    expect(state.history).toBe(history);
    expect(state.view.activePane).toBe("left");
    expect(state.view.panes.left.selection).toEqual(leftSelection);
    expect(state.view.panes.right.selection).toEqual(rightSelection);
    expect(state.contextMenu).toBeNull();
    expect(state.status?.text).toBe('Firefox launch requested for "Zebra"');
    expect(isAppDirty(state)).toBe(false);

    await expect(store.getState().openInFirefox("left", "bbbbbbbbbbbb")).resolves.toBe(false);
    expect(provider.debug.firefoxOpened).toEqual(["https://example.com/zebra"]);
    expect(store.getState().status?.text).toMatch(/smart queries are not supported/);
    expect(store.getState().history).toBe(history);
  });

  it("rejects a target-matching pending URI edit but not another field", async () => {
    const provider = richProvider();
    const store = await openRichStore(provider);
    store.setState({ pendingEditorDraft: { nodeId: "aaaaaaaaaaaa", field: "uri" } });
    await expect(store.getState().openInFirefox("left", "aaaaaaaaaaaa")).resolves.toBe(false);
    expect(provider.debug.firefoxOpened).toEqual([]);

    store.setState({ pendingEditorDraft: { nodeId: "aaaaaaaaaaaa", field: "title" } });
    await expect(store.getState().openInFirefox("left", "aaaaaaaaaaaa")).resolves.toBe(true);
    expect(provider.debug.firefoxOpened).toEqual(["https://example.com/zebra"]);
  });

  it("surfaces launcher failure without changing history", async () => {
    const provider = richProvider();
    const store = await openRichStore(provider);
    const history = store.getState().history;
    provider.debug.failNextFirefoxOpen();
    await expect(store.getState().openInFirefox("left", "aaaaaaaaaaaa")).resolves.toBe(false);
    expect(store.getState().status).toMatchObject({
      kind: "error",
      text: expect.stringContaining("simulated Firefox launch failure"),
    });
    expect(store.getState().history).toBe(history);
  });

  it("does not let a late result overwrite a newer status", async () => {
    const provider = richProvider();
    const store = await openRichStore(provider);
    const deferred = deferredVoid();
    provider.openInFirefox = () => deferred.promise;
    const action = store.getState().openInFirefox("left", "aaaaaaaaaaaa");
    store.getState().setStatus("Newer action");
    deferred.resolve();
    await expect(action).resolves.toBe(true);
    expect(store.getState().status?.text).toBe("Newer action");
  });

  it("invalidates a late result after save-conflict reload", async () => {
    const provider = richProvider();
    const store = await openRichStore(provider);
    const deferred = deferredVoid();
    provider.openInFirefox = () => deferred.promise;
    const action = store.getState().openInFirefox("left", "aaaaaaaaaaaa");
    provider.debug.writeExternalContent(FAKE_SAMPLE_PATH, JSON.stringify(createRichPlacesDoc()));
    store.setState({
      saveConflict: {
        kind: "external-change",
        path: FAKE_SAMPLE_PATH,
        intent: "save",
        message: "changed",
        pendingContent: "{}",
        expectedFingerprint: null,
        isSaveAs: false,
        format: "indented",
      },
    });
    await store.getState().resolveSaveConflict("reload");
    expect(store.getState().status?.text).toContain("Opened");
    deferred.resolve();
    await expect(action).resolves.toBe(true);
    expect(store.getState().status?.text).toContain("Opened");
    expect(store.getState().status?.text).not.toContain("launch requested");
  });

  it("invalidates a late result when repair completes", async () => {
    const provider = richProvider();
    const store = await openRichStore(provider);
    const deferred = deferredVoid();
    provider.openInFirefox = () => deferred.promise;
    const action = store.getState().openInFirefox("left", "aaaaaaaaaaaa");

    const broken = createValidPlacesDoc();
    const menu = findChild(broken, "menu________")!;
    const bookmark = (menu.children as Record<string, unknown>[])[0];
    delete bookmark.guid;
    store.getState().loadOpenedFile(
      openedFile(JSON.stringify(broken), "/virtual/broken.json"),
    );
    expect(store.getState().repair).not.toBeNull();
    const offer = store
      .getState()
      .repair!.validation.repairOffers.find((item) => item.kind === "synthesize-missing-guid")!;
    expect(store.getState().applyRepairOffer(offer.id)).toBe(true);
    expect(store.getState().repair).toBeNull();
    expect(store.getState().status?.text).toMatch(/^Repair complete/);

    deferred.resolve();
    await expect(action).resolves.toBe(true);
    expect(store.getState().status?.text).toMatch(/^Repair complete/);
  });
});

describe("Add separator below store action", () => {
  it("inserts once and restores supported view/identity state across undo and redo", async () => {
    const provider = richProvider();
    const store = await openRichStore(provider);
    store.getState().selectRow("left", "bbbbbbbbbbbb");
    store.getState().selectRow("right", "dddddddddddd");
    const initialView = store.getState().view;
    store.setState({
      view: {
        ...initialView,
        panes: {
          ...initialView.panes,
          left: { ...initialView.panes.left, anchorId: "aaaaaaaaaaaa" },
        },
      },
    });
    const nextId = store.getState().history!.present.nextId;
    expect(store.getState().openContextMenu("left", "aaaaaaaaaaaa", { x: 1, y: 2 })).toBe(true);
    expect(store.getState().addSeparatorBelow("left", "aaaaaaaaaaaa")).toBe(true);

    let state = store.getState();
    const createdId = state.history!.present.nodes["menu________"].children[1];
    const createdRaw = state.history!.present.nodes[createdId].raw;
    expect(createdId).not.toBe("ssssssssssss");
    expect(state.history!.present.nodes["menu________"].children).toEqual([
      "aaaaaaaaaaaa",
      createdId,
      "ssssssssssss",
      "bbbbbbbbbbbb",
      "ffffffffffff",
      "dddddddddddd",
    ]);
    expect(state.history!.past[state.history!.past.length - 1]?.label).toBe("Add separator");
    expect(state.view.activePane).toBe("left");
    expect(state.view.panes.left.selection).toEqual([createdId]);
    expect(state.view.panes.left.cursorId).toBe(createdId);
    expect(state.view.panes.left.anchorId).toBe(createdId);
    expect(state.view.panes.right.selection).toEqual(["dddddddddddd"]);
    expect(state.view.panes.right.cursorId).toBe("dddddddddddd");
    expect(state.history!.present.nextId).toBe(nextId + 1);
    expect(state.status?.text).toBe(
      `Added separator below "Zebra" — ${isMacPlatform() ? "Cmd+Z" : "Ctrl+Z"} to undo`,
    );
    expect(isAppDirty(state)).toBe(true);

    store.getState().setPaneScrollTop("left", 999);
    store.getState().undo();
    state = store.getState();
    expect(state.history!.present.nodes[createdId]).toBeUndefined();
    expect(state.view.activePane).toBe("right");
    expect(state.view.panes.left.selection).toEqual(["bbbbbbbbbbbb"]);
    expect(state.view.panes.left.cursorId).toBe("bbbbbbbbbbbb");
    expect(state.view.panes.left.anchorId).toBe("bbbbbbbbbbbb");
    expect(state.view.panes.left.scrollTop).toBe(999);
    expect(state.history!.present.nextId).toBe(nextId + 1);
    expect(isAppDirty(state)).toBe(false);

    store.getState().redo();
    state = store.getState();
    expect(state.history!.present.nodes["menu________"].children[1]).toBe(createdId);
    expect(state.history!.present.nodes[createdId].raw).toEqual(createdRaw);
    expect(state.view.activePane).toBe("left");
    expect(state.view.panes.left.selection).toEqual([createdId]);
    expect(state.history!.present.nextId).toBe(nextId + 1);
    expect(isAppDirty(state)).toBe(true);
  });

  it("rejects stale and folder targets without adding history", async () => {
    const provider = richProvider();
    const store = await openRichStore(provider);
    const history = store.getState().history;
    expect(store.getState().openContextMenu("left", "aaaaaaaaaaaa", { x: 1, y: 2 })).toBe(true);
    store.getState().toggleExpanded("left", "menu________");
    expect(store.getState().contextMenu).toBeNull();
    expect(store.getState().addSeparatorBelow("left", "aaaaaaaaaaaa")).toBe(false);
    expect(store.getState().history).toBe(history);
    expect(store.getState().status?.text).toMatch(/no longer visible/);

    store.getState().toggleExpanded("left", "menu________");
    expect(store.getState().addSeparatorBelow("left", "menu________")).toBe(false);
    expect(store.getState().history).toBe(history);
    expect(store.getState().status?.text).toMatch(/non-folder/);
  });
});

describe("context menu invalidation", () => {
  it("closes on view, scroll, and document edits while pending edits revalidate in place", async () => {
    const provider = richProvider();
    const store = await openRichStore(provider);
    const open = () => store.getState().openContextMenu("left", "aaaaaaaaaaaa", { x: 1, y: 2 });

    expect(open()).toBe(true);
    store.getState().selectRow("left", "bbbbbbbbbbbb");
    expect(store.getState().contextMenu).toBeNull();

    expect(open()).toBe(true);
    store.getState().setPaneScrollTop("left", 100);
    expect(store.getState().contextMenu).toBeNull();

    expect(open()).toBe(true);
    store.getState().editNodeField("aaaaaaaaaaaa", "title", "Edited");
    expect(store.getState().contextMenu).toBeNull();

    expect(open()).toBe(true);
    store.setState({ pendingEditorDraft: { nodeId: "aaaaaaaaaaaa", field: "uri" } });
    expect(store.getState().contextMenu?.targetId).toBe("aaaaaaaaaaaa");
    expect(store.getState().pendingEditorDraft?.field).toBe("uri");
  });
});
