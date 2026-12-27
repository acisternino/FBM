/**
 * Single-source-of-truth keymap (plan §9). Focus-aware: while focus is in a
 * text input only Enter (commit) and Esc (cancel) are mapped.
 */
import type { ModifierEvent } from "./platform";
import { hasPrimaryModifier } from "./platform";

export type CommandId =
  | "file.open"
  | "file.save"
  | "file.saveAs"
  | "file.quit"
  | "preferences.open"
  | "help.about"
  | "input.commit"
  | "input.cancel"
  | "history.undo"
  | "history.redo"
  | "clipboard.cut"
  | "clipboard.copy"
  | "clipboard.paste"
  | "node.edit"
  | "node.delete"
  | "contextMenu.open"
  | "pane.next"
  | "pane.prev"
  | "tree.moveUp"
  | "tree.moveDown"
  | "tree.moveHome"
  | "tree.moveEnd"
  | "tree.movePageUp"
  | "tree.movePageDown"
  | "tree.expandCollapse"
  | "tree.right"
  | "tree.left"
  | "tree.toggleSelection"
  | "tree.selectAll"
  | "tree.clearSelection"
  | "tree.reorderUp"
  | "tree.reorderDown";

export interface KeyEventLike extends ModifierEvent {
  key: string;
}

export interface KeymapContext {
  isMac: boolean;
  inTextInput: boolean;
}

export interface KeyResolution {
  command: CommandId;
  shift: boolean;
  primary: boolean;
  alt: boolean;
}

export interface ShortcutSpec {
  key: string;
  primary?: boolean;
  shift?: boolean;
  alt?: boolean;
}

export const SHORTCUT_SPECS: Partial<Record<CommandId, ShortcutSpec>> = {
  "file.open": { key: "O", primary: true },
  "file.save": { key: "S", primary: true },
  "file.saveAs": { key: "S", primary: true, shift: true },
  "preferences.open": { key: ",", primary: true },
  "help.about": undefined,
  "history.undo": { key: "Z", primary: true },
  "history.redo": { key: "Z", primary: true, shift: true },
  "clipboard.copy": { key: "C", primary: true },
  "clipboard.cut": { key: "X", primary: true },
  "clipboard.paste": { key: "V", primary: true },
  "node.edit": { key: "F2" },
  "node.delete": { key: "Delete" },
  "contextMenu.open": { key: "F10", shift: true },
  "tree.selectAll": { key: "A", primary: true },
  "tree.reorderUp": { key: "ArrowUp", alt: true },
  "tree.reorderDown": { key: "ArrowDown", alt: true },
};

const KEY_LABELS_MAC: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Enter: "↩",
  Escape: "Esc",
  " ": "Space",
  Tab: "⇥",
  ContextMenu: "Menu",
};

const KEY_LABELS_PC: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Enter: "Enter",
  Escape: "Esc",
  " ": "Space",
  Tab: "Tab",
  ContextMenu: "Menu",
};

export function formatShortcutSpec(spec: ShortcutSpec, isMac: boolean): string {
  const keyLabel = (isMac ? KEY_LABELS_MAC : KEY_LABELS_PC)[spec.key] ?? spec.key;
  if (isMac) {
    const parts: string[] = [];
    if (spec.alt) parts.push("⌥");
    if (spec.shift) parts.push("⇧");
    if (spec.primary) parts.push("⌘");
    return `${parts.join("")}${keyLabel}`;
  }
  const parts: string[] = [];
  if (spec.primary) parts.push("Ctrl");
  if (spec.shift) parts.push("Shift");
  if (spec.alt) parts.push("Alt");
  parts.push(keyLabel);
  return parts.join("+");
}

export function formatShortcut(command: CommandId, isMac: boolean): string {
  const spec = SHORTCUT_SPECS[command];
  return spec ? formatShortcutSpec(spec, isMac) : "";
}

function resolution(
  command: CommandId,
  event: KeyEventLike,
  primary: boolean,
): KeyResolution {
  return {
    command,
    shift: event.shiftKey,
    primary,
    alt: event.altKey,
  };
}

export function resolveKeyCommand(
  event: KeyEventLike,
  context: KeymapContext,
): KeyResolution | null {
  const { isMac, inTextInput } = context;
  const key = event.key;

  if (inTextInput) {
    if (key === "Enter") return resolution("input.commit", event, false);
    if (key === "Escape") return resolution("input.cancel", event, false);
    return null;
  }

  const primary = hasPrimaryModifier(event, isMac);
  const lower = key.length === 1 ? key.toLowerCase() : key;

  if (primary && !event.altKey) {
    if (lower === "o" && !event.shiftKey) return resolution("file.open", event, true);
    if (key === "," && !event.shiftKey) return resolution("preferences.open", event, true);
    if (lower === "s") return resolution(event.shiftKey ? "file.saveAs" : "file.save", event, true);
    if (lower === "z") return resolution(event.shiftKey ? "history.redo" : "history.undo", event, true);
    if (lower === "y" && !event.shiftKey && !isMac) return resolution("history.redo", event, true);
    if (lower === "a" && !event.shiftKey) return resolution("tree.selectAll", event, true);
    if (lower === "c" && !event.shiftKey) return resolution("clipboard.copy", event, true);
    if (lower === "x" && !event.shiftKey) return resolution("clipboard.cut", event, true);
    if (lower === "v" && !event.shiftKey) return resolution("clipboard.paste", event, true);
    if (key === "ArrowUp" && !event.shiftKey) return resolution("tree.moveUp", event, true);
    if (key === "ArrowDown" && !event.shiftKey) return resolution("tree.moveDown", event, true);
    return null;
  }

  if (primary) return null; // reject unassigned primary+modifier combinations

  if (event.altKey) {
    if (event.shiftKey) return null;
    if (key === "ArrowUp") return resolution("tree.reorderUp", event, false);
    if (key === "ArrowDown") return resolution("tree.reorderDown", event, false);
    return null;
  }

  if (key === "F2" && !event.shiftKey && !event.altKey) {
    return resolution("node.edit", event, false);
  }
  if ((key === "F10" && event.shiftKey) || key === "ContextMenu") {
    return resolution("contextMenu.open", event, false);
  }
  if (key === "Tab" && !primary && !event.altKey) {
    return resolution(event.shiftKey ? "pane.prev" : "pane.next", event, false);
  }
  if (event.shiftKey || event.altKey) {
    // Shift+arrows/Home/End/PgUp/PgDn extend selection.
    switch (key) {
      case "ArrowUp":
        return resolution("tree.moveUp", event, false);
      case "ArrowDown":
        return resolution("tree.moveDown", event, false);
      case "Home":
        return resolution("tree.moveHome", event, false);
      case "End":
        return resolution("tree.moveEnd", event, false);
      case "PageUp":
        return resolution("tree.movePageUp", event, false);
      case "PageDown":
        return resolution("tree.movePageDown", event, false);
      default:
        break;
    }
    return null;
  }

  switch (key) {
    case "ArrowUp":
      return resolution("tree.moveUp", event, false);
    case "ArrowDown":
      return resolution("tree.moveDown", event, false);
    case "Home":
      return resolution("tree.moveHome", event, false);
    case "End":
      return resolution("tree.moveEnd", event, false);
    case "PageUp":
      return resolution("tree.movePageUp", event, false);
    case "PageDown":
      return resolution("tree.movePageDown", event, false);
    case "ArrowLeft":
      return resolution("tree.left", event, false);
    case "ArrowRight":
      return resolution("tree.right", event, false);
    case "Enter":
      return resolution("tree.expandCollapse", event, false);
    case "Delete":
      return resolution("node.delete", event, false);
    case "Backspace":
      return isMac ? resolution("node.delete", event, false) : null;
    case "Escape":
      return resolution("tree.clearSelection", event, false);
    case " ":
    case "Spacebar":
      return resolution("tree.toggleSelection", event, false);
    default:
      return null;
  }
}
