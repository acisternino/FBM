import { useMemo } from "react";
import { dispatchCommand, isCommandEnabled } from "../model/commands";
import type { CommandId } from "../keys/keymap";
import { formatShortcut } from "../keys/keymap";
import { isMacPlatform } from "../keys/platform";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";
import { AboutIcon, OpenIcon, SaveAsIcon, SaveIcon } from "./icons";

interface ToolbarButtonDef {
  command: CommandId;
  label: string;
  testId: string;
  icon: typeof OpenIcon;
}

const LEFT_BUTTONS: ToolbarButtonDef[] = [
  { command: "file.open", label: "Open", testId: "toolbar-open", icon: OpenIcon },
  { command: "file.save", label: "Save", testId: "toolbar-save", icon: SaveIcon },
  { command: "file.saveAs", label: "Save As", testId: "toolbar-save-as", icon: SaveAsIcon },
];

const RIGHT_BUTTONS: ToolbarButtonDef[] = [
  { command: "help.about", label: "About", testId: "toolbar-about", icon: AboutIcon },
];

export function Toolbar() {
  const store = useAppStoreApi();
  const state = useAppStore((s) => s);
  const isMac = useMemo(() => isMacPlatform(), []);

  const renderButton = (def: ToolbarButtonDef) => {
    const Icon = def.icon;
    const enabled = isCommandEnabled(def.command, state);
    const shortcut = formatShortcut(def.command, isMac);
    const tooltip = shortcut ? `${def.label} (${shortcut})` : def.label;
    return (
      <button
        key={def.command}
        type="button"
        className="toolbar-button"
        data-testid={def.testId}
        aria-label={def.label}
        title={tooltip}
        disabled={!enabled}
        onClick={() => dispatchCommand(def.command, store)}
      >
        <Icon size={15} />
        <span>{def.label}</span>
      </button>
    );
  };

  return (
    <div className="toolbar" role="toolbar" aria-label="Main toolbar" data-testid="toolbar">
      <div className="toolbar-group">{LEFT_BUTTONS.map(renderButton)}</div>
      <div className="toolbar-group">{RIGHT_BUTTONS.map(renderButton)}</div>
    </div>
  );
}
