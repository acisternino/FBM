import { createFakeFileProvider } from "./fake";
import type { FileProvider } from "./fileProvider";

interface WailsWindow extends Window {
  _wails?: { environment?: { OS?: string; Arch?: string; Debug?: boolean } };
  webkit?: { messageHandlers?: { external?: { postMessage?: unknown } } };
  chrome?: { webview?: { postMessage?: unknown } };
  wails?: { invoke?: unknown };
}

export function isWailsRuntime(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as WailsWindow;
  return Boolean(w._wails?.environment);
}

/** Native Wails message bridge may exist before the runtime core injects `_wails.environment`. */
export function hasWailsBridge(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as WailsWindow;
  return Boolean(
    w.webkit?.messageHandlers?.external?.postMessage ||
      w.chrome?.webview?.postMessage ||
      w.wails?.invoke,
  );
}

let wailsProviderPromise: Promise<FileProvider> | null = null;

function lazyWailsProvider(): Promise<FileProvider> {
  if (!wailsProviderPromise) {
    wailsProviderPromise = import("./wails").then((mod) => mod.createWailsFileProvider());
  }
  return wailsProviderPromise;
}

function createLazyWailsFileProvider(): FileProvider {
  return {
    openFile: () => lazyWailsProvider().then((p) => p.openFile()),
    openStartup: () => lazyWailsProvider().then((p) => p.openStartup()),
    openPath: (path) => lazyWailsProvider().then((p) => p.openPath(path)),
    chooseSavePath: (defaultName) =>
      lazyWailsProvider().then((p) => p.chooseSavePath(defaultName)),
    saveDocument: (request) =>
      lazyWailsProvider().then((p) => p.saveDocument(request)),
    saveCopy: (content) => lazyWailsProvider().then((p) => p.saveCopy(content)),
    saveCopyToPath: (path, content) =>
      lazyWailsProvider().then((p) => p.saveCopyToPath(path, content)),
    loadPreferences: () => lazyWailsProvider().then((p) => p.loadPreferences()),
    savePreferences: (raw) => lazyWailsProvider().then((p) => p.savePreferences(raw)),
    openInFirefox: (uri) => lazyWailsProvider().then((p) => p.openInFirefox(uri)),
  };
}

let defaultProvider: FileProvider | null = null;

function waitForWailsRuntimeGrace(ms = 150): Promise<void> {
  if (typeof window === "undefined" || isWailsRuntime()) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    let timer: number | undefined;
    const cleanup = () => {
      window.removeEventListener("wails:runtime-config-ready", onReady);
      if (timer !== undefined) window.clearTimeout(timer);
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onReady = () => {
      if (isWailsRuntime()) finish();
    };
    window.addEventListener("wails:runtime-config-ready", onReady);
    timer = window.setTimeout(finish, ms);
  });
}

/**
 * Explicit provider bootstrap: a real Wails runtime is identified by either
 * the injected environment or the native message bridge (which exists before
 * runtime-core injection). Plain browsers use the fake provider. If neither is
 * available yet, wait briefly for `wails:runtime-config-ready` before falling
 * back to fake so the initial render cannot race Wails injection.
 */
export async function resolveDefaultFileProvider(): Promise<FileProvider> {
  if (defaultProvider) return defaultProvider;
  if (typeof window === "undefined") {
    defaultProvider = createFakeFileProvider();
    return defaultProvider;
  }
  if (isWailsRuntime() || hasWailsBridge()) {
    defaultProvider = createLazyWailsFileProvider();
    return defaultProvider;
  }
  await waitForWailsRuntimeGrace();
  if (!defaultProvider) {
    defaultProvider =
      isWailsRuntime() || hasWailsBridge()
        ? createLazyWailsFileProvider()
        : createFakeFileProvider();
  }
  return defaultProvider;
}

export function getDefaultFileProvider(): FileProvider {
  if (!defaultProvider) {
    defaultProvider =
      isWailsRuntime() || hasWailsBridge()
        ? createLazyWailsFileProvider()
        : createFakeFileProvider();
  }
  return defaultProvider;
}

/** Test-only hook to reset the singleton provider between test cases. */
export function setDefaultFileProviderForTests(provider: FileProvider | null): void {
  defaultProvider = provider;
  wailsProviderPromise = null;
}

/**
 * Subscribes to native window-close requests emitted by the Go close hook.
 * The frontend decides whether to save/discard/cancel before quitting.
 */
export function onCloseRequested(callback: () => void): () => void {
  if (typeof window === "undefined" || (!isWailsRuntime() && !hasWailsBridge())) {
    return () => {};
  }
  let disposed = false;
  let off: (() => void) | null = null;
  void import("@wailsio/runtime")
    .then(({ Events }) => {
      if (disposed) return;
      off = Events.On("FBM:close-requested", () => callback());
    })
    .catch(() => {});
  return () => {
    disposed = true;
    off?.();
  };
}

export function setWindowTitle(title: string): void {
  if (typeof document !== "undefined") document.title = title;
  if (isWailsRuntime() || hasWailsBridge()) {
    void import("@wailsio/runtime")
      .then(({ Window }) => Window.SetTitle(title))
      .catch(() => {});
  }
}

export function quitApplication(): void {
  if (!isWailsRuntime() && !hasWailsBridge()) return;
  void import("@wailsio/runtime")
    .then(({ Application }) => Application.Quit())
    .catch(() => {});
}

export type { FileProvider };
