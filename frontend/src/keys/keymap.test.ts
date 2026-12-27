import { describe, expect, it } from "vitest";
import {
  formatShortcut,
  formatShortcutSpec,
  resolveKeyCommand,
  type KeyEventLike,
} from "./keymap";
import {
  hasPrimaryModifier,
  isMacFromEnvironment,
  primaryModifierName,
} from "./platform";

function key(keyValue: string, mods: Partial<KeyEventLike> = {}): KeyEventLike {
  return {
    key: keyValue,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...mods,
  };
}

describe("platform shortcuts", () => {
  it("detects macOS and primary modifier", () => {
    expect(isMacFromEnvironment("MacIntel", "Mozilla/5.0")).toBe(true);
    expect(isMacFromEnvironment("Linux x86_64", "Mozilla/5.0")).toBe(false);
    expect(primaryModifierName(true)).toBe("Cmd");
    expect(primaryModifierName(false)).toBe("Ctrl");
    expect(
      hasPrimaryModifier({ ctrlKey: false, metaKey: true, altKey: false, shiftKey: false }, true),
    ).toBe(true);
    expect(
      hasPrimaryModifier({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, false),
    ).toBe(true);
  });

  it("formats shortcut hints for mac and pc", () => {
    expect(formatShortcut("file.open", true)).toBe("⌘O");
    expect(formatShortcut("file.open", false)).toBe("Ctrl+O");
    expect(formatShortcut("file.saveAs", true)).toBe("⇧⌘S");
    expect(formatShortcut("file.saveAs", false)).toBe("Ctrl+Shift+S");
    expect(formatShortcut("node.edit", false)).toBe("F2");
    expect(formatShortcut("node.delete", false)).toBe("Delete");
    expect(formatShortcut("node.delete", true)).toBe("Delete");
    expect(formatShortcut("contextMenu.open", false)).toBe("Shift+F10");
    expect(formatShortcut("tree.reorderUp", false)).toBe("Alt+↑");
    expect(formatShortcut("tree.reorderUp", true)).toBe("⌥↑");
    expect(formatShortcut("file.quit", false)).toBe("");
    expect(formatShortcut("help.about", true)).toBe("");
    expect(formatShortcut("preferences.open", false)).toBe("Ctrl+,");
    expect(formatShortcut("preferences.open", true)).toBe("⌘,");
    expect(formatShortcutSpec({ key: "ArrowDown", primary: true }, false)).toBe("Ctrl+↓");
  });
});

describe("resolveKeyCommand", () => {
  const mac = { isMac: true, inTextInput: false };
  const pc = { isMac: false, inTextInput: false };

  it("maps file and help shortcuts with platform primary modifier", () => {
    expect(resolveKeyCommand(key("o", { ctrlKey: true }), pc)?.command).toBe("file.open");
    expect(resolveKeyCommand(key("o", { metaKey: true }), mac)?.command).toBe("file.open");
    expect(resolveKeyCommand(key("o", { metaKey: true }), pc)).toBeNull();
    expect(resolveKeyCommand(key("s", { ctrlKey: true }), pc)?.command).toBe("file.save");
    expect(
      resolveKeyCommand(key("S", { ctrlKey: true, shiftKey: true }), pc)?.command,
    ).toBe("file.saveAs");
    expect(resolveKeyCommand(key("s", { metaKey: true }), mac)?.command).toBe("file.save");
    expect(resolveKeyCommand(key(",", { ctrlKey: true }), pc)?.command).toBe(
      "preferences.open",
    );
    expect(resolveKeyCommand(key(",", { metaKey: true }), mac)?.command).toBe(
      "preferences.open",
    );
    expect(resolveKeyCommand(key(",", { metaKey: true }), pc)).toBeNull();
    expect(resolveKeyCommand(key(",", { ctrlKey: true, shiftKey: true }), pc)).toBeNull();
  });

  it("maps undo/redo and clipboard shortcuts", () => {
    expect(resolveKeyCommand(key("z", { ctrlKey: true }), pc)?.command).toBe("history.undo");
    expect(
      resolveKeyCommand(key("z", { ctrlKey: true, shiftKey: true }), pc)?.command,
    ).toBe("history.redo");
    expect(resolveKeyCommand(key("y", { ctrlKey: true }), pc)?.command).toBe("history.redo");
    expect(resolveKeyCommand(key("y", { ctrlKey: true }), mac)).toBeNull();
    expect(resolveKeyCommand(key("z", { metaKey: true, shiftKey: true }), mac)?.command).toBe(
      "history.redo",
    );
    expect(resolveKeyCommand(key("c", { ctrlKey: true }), pc)?.command).toBe("clipboard.copy");
    expect(resolveKeyCommand(key("x", { ctrlKey: true }), pc)?.command).toBe("clipboard.cut");
    expect(resolveKeyCommand(key("v", { ctrlKey: true }), pc)?.command).toBe("clipboard.paste");
    expect(resolveKeyCommand(key("a", { ctrlKey: true }), pc)?.command).toBe("tree.selectAll");
  });

  it("maps tree navigation keys and modifiers", () => {
    expect(resolveKeyCommand(key("ArrowDown"), pc)?.command).toBe("tree.moveDown");
    expect(resolveKeyCommand(key("ArrowUp"), pc)?.command).toBe("tree.moveUp");
    expect(resolveKeyCommand(key("Home"), pc)?.command).toBe("tree.moveHome");
    expect(resolveKeyCommand(key("End"), pc)?.command).toBe("tree.moveEnd");
    expect(resolveKeyCommand(key("PageUp"), pc)?.command).toBe("tree.movePageUp");
    expect(resolveKeyCommand(key("PageDown"), pc)?.command).toBe("tree.movePageDown");
    expect(resolveKeyCommand(key("ArrowRight"), pc)?.command).toBe("tree.right");
    expect(resolveKeyCommand(key("ArrowLeft"), pc)?.command).toBe("tree.left");
    expect(resolveKeyCommand(key("Enter"), pc)?.command).toBe("tree.expandCollapse");
    expect(resolveKeyCommand(key(" "), pc)?.command).toBe("tree.toggleSelection");
    expect(resolveKeyCommand(key("Escape"), pc)?.command).toBe("tree.clearSelection");

    const shiftDown = resolveKeyCommand(key("ArrowDown", { shiftKey: true }), pc);
    expect(shiftDown).toMatchObject({ command: "tree.moveDown", shift: true, primary: false });
    const ctrlDown = resolveKeyCommand(key("ArrowDown", { ctrlKey: true }), pc);
    expect(ctrlDown).toMatchObject({ command: "tree.moveDown", primary: true, shift: false });
  });

  it("maps pane, edit, context menu and reorder shortcuts", () => {
    expect(resolveKeyCommand(key("Tab"), pc)).toMatchObject({ command: "pane.next", shift: false });
    expect(resolveKeyCommand(key("Tab", { shiftKey: true }), pc)).toMatchObject({
      command: "pane.prev",
      shift: true,
    });
    expect(resolveKeyCommand(key("F2"), pc)?.command).toBe("node.edit");
    expect(resolveKeyCommand(key("F10", { shiftKey: true }), pc)?.command).toBe(
      "contextMenu.open",
    );
    expect(resolveKeyCommand(key("ContextMenu"), pc)?.command).toBe("contextMenu.open");
    expect(resolveKeyCommand(key("ArrowUp", { altKey: true }), pc)?.command).toBe(
      "tree.reorderUp",
    );
    expect(resolveKeyCommand(key("ArrowDown", { altKey: true }), pc)?.command).toBe(
      "tree.reorderDown",
    );
  });

  it("maps plain Delete and macOS tree Backspace only", () => {
    expect(resolveKeyCommand(key("Delete"), pc)?.command).toBe("node.delete");
    expect(resolveKeyCommand(key("Delete"), mac)?.command).toBe("node.delete");
    expect(resolveKeyCommand(key("Backspace"), mac)?.command).toBe("node.delete");
    expect(resolveKeyCommand(key("Backspace"), pc)).toBeNull();
    expect(resolveKeyCommand(key("Delete", { shiftKey: true }), pc)).toBeNull();
    expect(resolveKeyCommand(key("Delete", { ctrlKey: true }), pc)).toBeNull();
    expect(resolveKeyCommand(key("Delete", { metaKey: true }), mac)).toBeNull();
    expect(resolveKeyCommand(key("Delete", { altKey: true }), pc)).toBeNull();
    expect(resolveKeyCommand(key("Backspace", { shiftKey: true }), mac)).toBeNull();
    expect(
      resolveKeyCommand(key("Delete"), { isMac: false, inTextInput: true }),
    ).toBeNull();
    expect(
      resolveKeyCommand(key("Backspace"), { isMac: true, inTextInput: true }),
    ).toBeNull();
  });

  it("restricts text-input focus to Enter commit and Esc cancel", () => {
    const context = { isMac: false, inTextInput: true };
    expect(resolveKeyCommand(key("Enter"), context)?.command).toBe("input.commit");
    expect(resolveKeyCommand(key("Escape"), context)?.command).toBe("input.cancel");
    expect(resolveKeyCommand(key("s", { ctrlKey: true }), context)).toBeNull();
    expect(resolveKeyCommand(key("ArrowDown"), context)).toBeNull();
    expect(resolveKeyCommand(key(" "), context)).toBeNull();
  });

  it("rejects unassigned combined modifier combinations", () => {
    expect(
      resolveKeyCommand(key("ArrowDown", { ctrlKey: true, altKey: true }), pc),
    ).toBeNull();
    expect(
      resolveKeyCommand(key("ArrowDown", { metaKey: true, altKey: true }), mac),
    ).toBeNull();
    expect(
      resolveKeyCommand(key("ArrowDown", { altKey: true, shiftKey: true }), pc),
    ).toBeNull();
    expect(resolveKeyCommand(key("z", { ctrlKey: true, altKey: true }), pc)).toBeNull();
  });

  it("returns null for unmapped keys", () => {
    expect(resolveKeyCommand(key("q", { ctrlKey: true }), pc)).toBeNull();
    expect(resolveKeyCommand(key("F5"), pc)).toBeNull();
  });
});
