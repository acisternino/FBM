/**
 * Command dispatcher and availability shared by menus, toolbar, keymap and
 * toolbar/menu disabled-state synchronization (plan §3, §9, §10.1).
 */
import type { CommandId } from "../keys/keymap";
import type { AppStore, AppStoreState } from "./store";
import { getCommandTargets } from "./selection";
import {
  canRedo,
  canUndo,
} from "./history";
import { isCutClipboardValid } from "./clipboard";
import { isAppDirty } from "./store";
import { resolveDeleteTargets } from "./delete";

export interface CommandDescriptor {
  id: CommandId;
  label: string;
}

export const COMMAND_LABELS: Record<CommandId, string> = {
  "file.open": "Open…",
  "file.save": "Save",
  "file.saveAs": "Save As…",
  "file.quit": "Quit",
  "preferences.open": "Preferences…",
  "help.about": "About",
  "input.commit": "Commit",
  "input.cancel": "Cancel",
  "history.undo": "Undo",
  "history.redo": "Redo",
  "clipboard.cut": "Cut",
  "clipboard.copy": "Copy",
  "clipboard.paste": "Paste",
  "node.edit": "Edit properties",
  "node.delete": "Delete",
  "contextMenu.open": "Context menu",
  "pane.next": "Next pane",
  "pane.prev": "Previous pane",
  "tree.moveUp": "Move up",
  "tree.moveDown": "Move down",
  "tree.moveHome": "Move to first row",
  "tree.moveEnd": "Move to last row",
  "tree.movePageUp": "Move up one page",
  "tree.movePageDown": "Move down one page",
  "tree.expandCollapse": "Expand / collapse",
  "tree.right": "Expand or move to first child",
  "tree.left": "Collapse or move to parent",
  "tree.toggleSelection": "Toggle selection",
  "tree.selectAll": "Select all visible rows",
  "tree.clearSelection": "Clear selection",
  "tree.reorderUp": "Move up in folder",
  "tree.reorderDown": "Move down in folder",
};

export function isCommandEnabled(id: CommandId, state: AppStoreState): boolean {
  const doc = state.history?.present ?? null;
  const hasDoc = Boolean(doc) && !state.repair;
  const hasErrors = state.repair
    ? state.repair.validation.errors.length > 0
    : (doc?.validation.errors.length ?? 0) > 0;

  switch (id) {
    case "file.open":
    case "file.quit":
    case "preferences.open":
    case "help.about":
      return true;
    case "file.save":
      return (
        hasDoc &&
        !hasErrors &&
        !state.pendingEditorError &&
        (isAppDirty(state) || state.pendingEditorDraft !== null)
      );
    case "file.saveAs":
      return hasDoc && !hasErrors && !state.pendingEditorError;
    case "history.undo":
      return state.repair
        ? state.repair.past.length > 0
        : Boolean(state.history) && canUndo(state.history!);
    case "history.redo":
      return state.repair
        ? state.repair.future.length > 0
        : Boolean(state.history) && canRedo(state.history!);
    case "clipboard.cut":
    case "clipboard.copy": {
      if (!hasDoc || !doc) return false;
      const targets = getCommandTargets(doc, state.view.panes[state.view.activePane]);
      return targets.payloadIds.length > 0;
    }
    case "clipboard.paste": {
      if (!hasDoc || !doc) return false;
      if (state.clipboard.mode === null) return false;
      if (
        state.clipboard.mode === "cut" &&
        !isCutClipboardValid(doc, state.clipboard)
      ) {
        return false;
      }
      const targets = getCommandTargets(doc, state.view.panes[state.view.activePane]);
      return targets.pasteParentId !== null;
    }
    case "contextMenu.open": {
      if (!hasDoc || !doc) return false;
      const targets = getCommandTargets(doc, state.view.panes[state.view.activePane]);
      return (
        targets.contextTargetId !== null &&
        doc.nodes[targets.contextTargetId]?.kind === "folder"
      );
    }
    case "input.commit":
    case "input.cancel":
      return false;
    case "node.edit": {
      if (!hasDoc || !doc) return false;
      const targets = getCommandTargets(doc, state.view.panes[state.view.activePane]);
      return targets.editNodeId !== null;
    }
    case "node.delete": {
      if (!hasDoc || !doc || hasErrors) return false;
      const activePane = state.view.panes[state.view.activePane];
      return resolveDeleteTargets(doc, activePane).length > 0;
    }
    case "pane.next":
    case "pane.prev":
      return true;
    case "tree.moveUp":
    case "tree.moveDown":
    case "tree.moveHome":
    case "tree.moveEnd":
    case "tree.movePageUp":
    case "tree.movePageDown":
    case "tree.expandCollapse":
    case "tree.right":
    case "tree.left":
    case "tree.toggleSelection":
    case "tree.selectAll":
    case "tree.clearSelection":
    case "tree.reorderUp":
    case "tree.reorderDown":
      return hasDoc;
    default:
      return false;
  }
}

export interface CommandDispatchOptions {
  shift?: boolean;
  primary?: boolean;
}

export function dispatchCommand(
  id: CommandId,
  store: AppStore,
  options: CommandDispatchOptions = {},
): boolean {
  const state = store.getState();
  if (!isCommandEnabled(id, state)) return false;
  if (state.status) state.clearStatus();
  const activePane = state.view.activePane;
  switch (id) {
    case "file.open":
      void state.openFile();
      return true;
    case "file.save":
      void state.saveDocument();
      return true;
    case "file.saveAs":
      void state.saveAsCopy();
      return true;
    case "file.quit":
      state.quitApp();
      return true;
    case "preferences.open":
      state.openPreferences();
      return true;
    case "help.about":
      state.openAbout();
      return true;
    case "history.undo":
      state.undo();
      return true;
    case "history.redo":
      state.redo();
      return true;
    case "clipboard.cut":
      state.cutSelection();
      return true;
    case "clipboard.copy":
      state.copySelection();
      return true;
    case "clipboard.paste":
      state.pasteClipboard();
      return true;
    case "contextMenu.open":
      state.openContextMenuForCursor();
      return true;
    case "node.edit":
      state.focusTitleField();
      return true;
    case "node.delete":
      state.deleteSelection();
      return true;
    case "pane.next":
    case "pane.prev":
      state.toggleActivePane();
      return true;
    case "tree.moveUp":
    case "tree.moveDown":
    case "tree.moveHome":
    case "tree.moveEnd":
    case "tree.movePageUp":
    case "tree.movePageDown": {
      const movement =
        id === "tree.moveUp"
          ? "up"
          : id === "tree.moveDown"
            ? "down"
            : id === "tree.moveHome"
              ? "home"
              : id === "tree.moveEnd"
                ? "end"
                : id === "tree.movePageUp"
                  ? "pageUp"
                  : "pageDown";
      state.moveCursor(activePane, movement, {
        extendSelection: Boolean(options.shift),
        preserveSelection: Boolean(options.primary && !options.shift),
      });
      return true;
    }
    case "tree.expandCollapse":
      state.treeEnter(activePane);
      return true;
    case "tree.right":
      state.treeRight(activePane);
      return true;
    case "tree.left":
      state.treeLeft(activePane);
      return true;
    case "tree.toggleSelection":
      state.toggleCursorSelection(activePane);
      return true;
    case "tree.selectAll":
      state.selectAllVisible(activePane);
      return true;
    case "tree.clearSelection":
      state.clearSelection(activePane);
      return true;
    case "tree.reorderUp":
      state.reorderSelection(-1);
      return true;
    case "tree.reorderDown":
      state.reorderSelection(1);
      return true;
    default:
      return false;
  }
}
