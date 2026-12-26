import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { loadPlacesBackup } from "../schema/places/adapter";
import { createHistory, commitHistory } from "../model/history";
import { editNode } from "../model/operations";
import { createOperationEnv } from "../schema/places/adapter";
import { createAppStore } from "../model/store";
import { createFakeFileProvider } from "../platform/fake";
import { AppStoreContext } from "../ui/AppStoreContext";
import { AppShell } from "../ui/AppShell";
import { setVirtualizationEnabledForBenchmark } from "../ui/virtualization";
import { build20kDoc } from "../schema/places/fixtures/benchmark";
import "../ui/tokens.css";
import "../ui/shell.css";

declare global {
  interface Window {
    __M3_BENCHMARK__?: Record<string, unknown>;
    gc?: () => void;
    performance: Performance & { memory?: { usedJSHeapSize: number } };
  }
}

function heapUsed(): number | null {
  const memory = window.performance.memory;
  return memory ? memory.usedJSHeapSize : null;
}

function toMB(bytes: number | null): number | null {
  return bytes === null ? null : Math.round((bytes / (1024 * 1024)) * 100) / 100;
}

async function nextPaint(): Promise<void> {
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
}

async function run() {
  const params = new URLSearchParams(window.location.search);
  const virtualization = params.get("virtualization") !== "off";
  setVirtualizationEnabledForBenchmark(virtualization);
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
  // Let ResizeObserver-driven viewport stabilization and paint settle before
  // recording the initial render measurement.
  await nextPaint();
  const initialRenderMs = performance.now() - renderStart;
  const domRowCount = document.querySelectorAll('[role="treeitem"]').length;
  if (typeof window.gc === "function") {
    window.gc();
    window.gc();
  }
  const heapAfterRender = heapUsed();

  const renderedBookmarkEl = document.querySelector<HTMLElement>(
    '[role="treeitem"][data-kind="bookmark"]',
  );
  const targetId =
    renderedBookmarkEl?.getAttribute("data-row-id") ?? firstBookmarkId;
  const updateStart = performance.now();
  flushSync(() => {
    store.getState().selectRow("left", targetId);
  });
  await nextPaint();
  const selectionUpdateMs = performance.now() - updateStart;

  // Row count after selecting; verify DOM state updated.
  const selectedRows = document.querySelectorAll('[role="treeitem"][data-selected="true"]').length;

  window.__M3_BENCHMARK__ = {
    virtualization,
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
