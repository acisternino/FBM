import { createContext, useContext } from "react";
import { useStore } from "zustand";
import type { AppStore, AppStoreState } from "../model/store";

export const AppStoreContext = createContext<AppStore | null>(null);

export function useAppStore<T>(selector: (state: AppStoreState) => T): T {
  const store = useContext(AppStoreContext);
  if (!store) throw new Error("AppStoreContext is missing");
  return useStore(store, selector);
}

export function useAppStoreApi(): AppStore {
  const store = useContext(AppStoreContext);
  if (!store) throw new Error("AppStoreContext is missing");
  return store;
}
