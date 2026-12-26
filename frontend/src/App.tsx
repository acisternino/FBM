import { useEffect, useState } from "react";
import { getDefaultFileProvider, type FileProvider } from "./platform";
import { createAppStore } from "./model/store";
import { AppStoreContext } from "./ui/AppStoreContext";
import { AppShell } from "./ui/AppShell";
import "./ui/tokens.css";
import "./ui/shell.css";

export default function App({ provider }: { provider?: FileProvider }) {
  const [resolvedProvider] = useState<FileProvider>(() => provider ?? getDefaultFileProvider());
  const [store] = useState(() => createAppStore(resolvedProvider));

  useEffect(() => {
    let cancelled = false;
    resolvedProvider
      .openStartup()
      .then((file) => {
        if (cancelled || !file) return;
        store.getState().loadOpenedFile(file);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : String(error);
        store.getState().setStatus(`Could not open startup file: ${message}`, "error");
      });
    return () => {
      cancelled = true;
    };
  }, [resolvedProvider, store]);

  return (
    <AppStoreContext.Provider value={store}>
      <AppShell />
    </AppStoreContext.Provider>
  );
}
