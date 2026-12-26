import { createFakeFileProvider } from "./fake";
import type { FileProvider } from "./fileProvider";

interface WailsWindow extends Window {
  _wails?: { environment?: { OS?: string; Arch?: string; Debug?: boolean } };
}

export function isWailsRuntime(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as WailsWindow;
  return Boolean(w._wails?.environment);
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
    saveCopy: (content) => lazyWailsProvider().then((p) => p.saveCopy(content)),
    saveCopyToPath: (path, content) =>
      lazyWailsProvider().then((p) => p.saveCopyToPath(path, content)),
  };
}

let defaultProvider: FileProvider | null = null;

export function getDefaultFileProvider(): FileProvider {
  if (!defaultProvider) {
    defaultProvider = isWailsRuntime() ? createLazyWailsFileProvider() : createFakeFileProvider();
  }
  return defaultProvider;
}

/** Test-only hook to reset the singleton provider between test cases. */
export function setDefaultFileProviderForTests(provider: FileProvider | null): void {
  defaultProvider = provider;
}

export function setWindowTitle(title: string): void {
  if (typeof document !== "undefined") document.title = title;
  if (isWailsRuntime()) {
    void import("@wailsio/runtime")
      .then(({ Window }) => Window.SetTitle(title))
      .catch(() => {});
  }
}

export function quitApplication(): void {
  if (!isWailsRuntime()) return;
  void import("@wailsio/runtime")
    .then(({ Application }) => Application.Quit())
    .catch(() => {});
}

export type { FileProvider };
