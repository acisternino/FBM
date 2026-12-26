import { useEffect, useRef, useState } from "react";
import { resolveDefaultFileProvider, type FileProvider } from "./platform";
import { createAppStore, type AppStore } from "./model/store";
import { AppStoreContext } from "./ui/AppStoreContext";
import { AppShell } from "./ui/AppShell";
import "./ui/tokens.css";
import "./ui/shell.css";

export default function App({ provider }: { provider?: FileProvider }) {
  const [store, setStore] = useState<AppStore | null>(() =>
    provider ? createAppStore(provider) : null,
  );
  const startupStarted = useRef(false);

  useEffect(() => {
    if (provider || store) return;
    let cancelled = false;
    resolveDefaultFileProvider().then((resolved) => {
      if (cancelled) return;
      setStore(createAppStore(resolved));
    });
    return () => {
      cancelled = true;
    };
  }, [provider, store]);

  useEffect(() => {
    if (!store || startupStarted.current) return;
    startupStarted.current = true;
    void store.getState().openStartup();
  }, [store]);

  if (!store) {
    return (
      <div className="app-shell" data-testid="app-loading">
        <div className="pane-empty">Loading…</div>
      </div>
    );
  }

  return (
    <AppStoreContext.Provider value={store}>
      <AppShell />
    </AppStoreContext.Provider>
  );
}
