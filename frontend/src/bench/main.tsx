import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { loadPlacesBackup } from "../schema/places/adapter";
import { createHistory, commitHistory } from "../model/history";
import { editNode } from "../model/operations";
import { createOperationEnv } from "../schema/places/identity";
import { createAppStore } from "../model/store";
import { createFakeFileProvider } from "../platform/fake";
import { AppStoreContext } from "../ui/AppStoreContext";
import { AppShell } from "../ui/AppShell";
import "../ui/tokens.css";
import "../ui/shell.css";

declare global {
  interface Window {
    __M3_BENCHMARK__?: Record<string, unknown>;
    gc?: () => void;
    performance: Performance & { memory?: { usedJSHeapSize: number } };
  }
}

function bookmark(index: number, id: number, position: number) {
  return {
    guid: `b${String(index).padStart(11, "0")}`,
    title: `Bookmark ${index}`,
    uri: `https://example.com/${index}`,
    index: position,
    dateAdded: 1000,
    lastModified: 1000,
    id,
    typeCode: 1,
    type: "text/x-moz-place",
  };
}

function folder(guid: string, title: string, index: number, id: number, children: unknown[]) {
  return {
    guid,
    title,
    index,
    dateAdded: 1000,
    lastModified: 1000,
    id,
    typeCode: 2,
    type: "text/x-moz-place-container",
    children,
  };
}

function build20kDoc(): Record<string, unknown> {
  // 1 root + 4 builtins + 3 extra builtin children + 15 chain folders + 19,977 bookmarks = 20,000 nodes.
  let deepest: Record<string, unknown> = folder(
    `f${String(15).padStart(11, "0")}`,
    "Chain 15",
    0,
    5000 + 15,
    Array.from({ length: 19977 }, (_, i) => bookmark(i, 10000 + i, i)),
  );
  for (let i = 14; i >= 1; i -= 1) {
    deepest = folder(
      `f${String(i).padStart(11, "0")}`,
      `Chain ${i}`,
      0,
      5000 + i,
      [deepest],
    );
  }
  const menu = {
    guid: "menu________",
    title: "menu",
    index: 0,
    dateAdded: 1000,
    lastModified: 1000,
    id: 2,
    typeCode: 2,
    type: "text/x-moz-place-container",
    root: "bookmarksMenuFolder",
    children: [deepest],
  };
  const toolbar: Record<string, unknown> = folder(
    "toolbar_____",
    "toolbar",
    1,
    3,
    [bookmark(90000, 90001, 0)],
  );
  toolbar.root = "toolbarFolder";
  const unfiled: Record<string, unknown> = folder(
    "unfiled_____",
    "unfiled",
    2,
    4,
    [bookmark(90001, 90002, 0)],
  );
  unfiled.root = "unfiledBookmarksFolder";
  const mobile: Record<string, unknown> = folder(
    "mobile______",
    "mobile",
    3,
    5,
    [bookmark(90002, 90003, 0)],
  );
  mobile.root = "mobileFolder";
  return {
    guid: "root________",
    title: "",
    index: 0,
    dateAdded: 1000,
    lastModified: 1000,
    id: 1,
    typeCode: 2,
    type: "text/x-moz-place-container",
    root: "placesRoot",
    children: [menu, toolbar, unfiled, mobile],
  };
}

function heapUsed(): number | null {
  const memory = window.performance.memory;
  return memory ? memory.usedJSHeapSize : null;
}

function toMB(bytes: number | null): number | null {
  return bytes === null ? null : Math.round((bytes / (1024 * 1024)) * 100) / 100;
}

async function run() {
  const json = JSON.stringify(build20kDoc());
  const loaded = loadPlacesBackup(json);
  if (loaded.status !== "ok") {
    window.__M3_BENCHMARK__ = {
      error: `load failed: ${loaded.status}`,
    };
    return;
  }
  const doc = loaded.document;
  const containers = Object.values(doc.nodes)
    .filter((node) => node.children.length > 0)
    .map((node) => node.id);
  const expanded = new Set(containers);

  // Undo history memory: 100 single-node edits (max depth 100) on the 20k doc.
  if (typeof window.gc === "function") {
    window.gc();
    window.gc();
  }
  const heapBeforeHistory = heapUsed();
  let history = createHistory(doc);
  const env = createOperationEnv({
    now: () => 7000,
    nextId: doc.nextId,
  });
  const firstBookmarkId = Object.values(doc.nodes).find((n) => n.kind === "bookmark")!.id;
  for (let i = 0; i < 100; i += 1) {
    const edited = editNode(history.present, firstBookmarkId, { title: `Edited ${i}` }, env);
    if (!edited.ok) throw new Error(edited.error);
    history = commitHistory(history, edited.state, { label: `Edit ${i}` });
  }
  if (typeof window.gc === "function") {
    window.gc();
    window.gc();
  }
  const heapAfterHistory = heapUsed();

  // Render the real shell with 20k nodes fully expanded in both panes.
  const store = createAppStore(createFakeFileProvider());
  store.setState({
    history: createHistory(doc),
    view: {
      activePane: "left",
      panes: {
        left: {
          expanded: new Set(expanded),
          selection: [],
          cursorId: null,
          anchorId: null,
          scrollTop: 0,
        },
        right: {
          expanded: new Set(expanded),
          selection: [],
          cursorId: null,
          anchorId: null,
          scrollTop: 0,
        },
      },
    },
    inspectorOpen: true,
  });

  const container = document.getElementById("root")!;
  const root = createRoot(container);
  if (typeof window.gc === "function") {
    window.gc();
    window.gc();
  }
  const heapBeforeRender = heapUsed();
  const renderStart = performance.now();
  flushSync(() => {
    root.render(
      <AppStoreContext.Provider value={store}>
        <AppShell />
      </AppStoreContext.Provider>,
    );
  });
  const initialRenderMs = performance.now() - renderStart;
  const domRowCount = document.querySelectorAll('[role="treeitem"]').length;
  if (typeof window.gc === "function") {
    window.gc();
    window.gc();
  }
  const heapAfterRender = heapUsed();

  const targetId =
    Object.values(doc.nodes).find((n) => n.kind === "bookmark" && n.raw.title === "Bookmark 0")?.id ??
    firstBookmarkId;
  const updateStart = performance.now();
  flushSync(() => {
    store.getState().selectRow("left", targetId);
  });
  const selectionUpdateMs = performance.now() - updateStart;

  // Row count after selecting; verify DOM state updated.
  const selectedRows = document.querySelectorAll('[role="treeitem"][data-selected="true"]').length;

  window.__M3_BENCHMARK__ = {
    nodeCount: Object.keys(doc.nodes).length,
    visibleRowsPerPane: Object.keys(doc.nodes).length - 1,
    domRowCount,
    selectedRows,
    initialRenderMs: Math.round(initialRenderMs * 100) / 100,
    selectionUpdateMs: Math.round(selectionUpdateMs * 100) / 100,
    heapBeforeRenderMB: toMB(heapBeforeRender),
    heapAfterRenderMB: toMB(heapAfterRender),
    renderHeapDeltaMB:
      heapBeforeRender !== null && heapAfterRender !== null
        ? toMB(heapAfterRender - heapBeforeRender)
        : null,
    historyEntries: history.past.length,
    heapBeforeHistoryMB: toMB(heapBeforeHistory),
    heapAfterHistoryMB: toMB(heapAfterHistory),
    historyHeapDeltaMB:
      heapBeforeHistory !== null && heapAfterHistory !== null
        ? toMB(heapAfterHistory - heapBeforeHistory)
        : null,
    gcAvailable: typeof window.gc === "function",
    memoryApiAvailable: heapUsed() !== null,
    userAgent: navigator.userAgent,
  };
}

void run();
