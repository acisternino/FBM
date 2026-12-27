import { useEffect, useMemo } from "react";
import { dispatchCommand, isCommandEnabled } from "../model/commands";
import { isAppDirty } from "../model/store";
import { isMacPlatform } from "../keys/platform";
import { resolveKeyCommand } from "../keys/keymap";
import { onCloseRequested, setWindowTitle } from "../platform";
import { TreeDndProvider } from "../dnd/TreeDndContext";
import { AboutDialog } from "./AboutDialog";
import { ContextMenu } from "./ContextMenu";
import { DeleteConfirmDialog } from "./DeleteConfirmDialog";
import { PreferencesDialog } from "./PreferencesDialog";
import { SaveConflictDialog } from "./SaveConflictDialog";
import { UnsavedDialog } from "./UnsavedDialog";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";
import { MenuBar } from "./MenuBar";
import { StatusBar } from "./StatusBar";
import { Toolbar } from "./Toolbar";
import { Workspace } from "./Workspace";

export function AppShell() {
  const store = useAppStoreApi();
  const aboutOpen = useAppStore((s) => s.aboutOpen);
  const preferencesOpen = useAppStore((s) => s.preferencesOpen);
  const unsavedPrompt = useAppStore((s) => s.unsavedPrompt);
  const saveConflict = useAppStore((s) => s.saveConflict);
  const deletePrompt = useAppStore((s) => s.deletePrompt);
  const status = useAppStore((s) => s.status);
  const filePath = useAppStore(
    (s) => s.history?.present.filePath ?? s.repair?.filePath ?? null,
  );
  const dirty = useAppStore((s) => (s.history ? isAppDirty(s) : false));
  const isMac = useMemo(() => isMacPlatform(), []);

  useEffect(() => {
    const basename = filePath ? filePath.split(/[\\/]/).pop() || filePath : "";
    const title = `FBM${basename ? ` — ${basename}` : ""}${dirty ? " ●" : ""}`;
    setWindowTitle(title);
  }, [filePath, dirty]);

  useEffect(() => {
    return onCloseRequested(() => {
      store.getState().quitApp();
    });
  }, [store]);

  useEffect(() => {
    if (!status) return;
    const id = status.id;
    const timer = window.setTimeout(() => {
      const current = store.getState().status;
      if (current && current.id === id) store.getState().clearStatus(id);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [status, store]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const state = store.getState();
      if (
        state.aboutOpen ||
        state.preferencesOpen ||
        state.unsavedPrompt ||
        state.saveConflict ||
        state.deletePrompt
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest('[role="menu"], [role="dialog"]')) return;

      const inTextInput = Boolean(
        target &&
          (target instanceof HTMLInputElement ||
            target instanceof HTMLTextAreaElement ||
            target instanceof HTMLSelectElement ||
            target.isContentEditable),
      );
      const resolution = resolveKeyCommand(event, { isMac, inTextInput });
      if (!resolution) return;

      const treeCommand =
        resolution.command.startsWith("tree.") ||
        resolution.command === "node.edit" ||
        resolution.command === "node.delete" ||
        resolution.command === "contextMenu.open" ||
        resolution.command === "pane.next" ||
        resolution.command === "pane.prev";
      if (treeCommand) {
        const inTree =
          Boolean(target?.closest("[data-pane-tree]")) ||
          target === document.body ||
          target === document.documentElement ||
          target === null;
        if (!inTree) return;
      }

      if (resolution.command === "node.delete" && event.repeat) {
        event.preventDefault();
        return;
      }

      const enabled = isCommandEnabled(resolution.command, state);
      if (!enabled) {
        if (
          (resolution.command === "file.save" ||
            resolution.command === "file.saveAs") &&
          state.pendingEditorError
        ) {
          event.preventDefault();
          store.getState().focusPendingEditorError();
          return;
        }
        if (
          resolution.primary ||
          resolution.command.startsWith("file.") ||
          resolution.command === "contextMenu.open" ||
          resolution.command === "node.delete"
        ) {
          event.preventDefault();
        }
        return;
      }
      event.preventDefault();
      dispatchCommand(resolution.command, store, {
        shift: resolution.shift,
        primary: resolution.primary,
      });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMac, store]);

  return (
    <div className="app-shell" data-testid="app-shell">
      <MenuBar />
      <Toolbar />
      <TreeDndProvider>
        <Workspace />
      </TreeDndProvider>
      <ContextMenu />
      <StatusBar />
      {saveConflict ? <SaveConflictDialog /> : unsavedPrompt ? <UnsavedDialog /> : null}
      {aboutOpen && <AboutDialog />}
      {preferencesOpen && <PreferencesDialog />}
      {deletePrompt && (
        <DeleteConfirmDialog
          plan={deletePrompt.displayedPlan}
          onCancel={() => store.getState().cancelDeletePrompt()}
          onConfirm={() => {
            store.getState().confirmDeletePrompt();
          }}
        />
      )}
    </div>
  );
}
