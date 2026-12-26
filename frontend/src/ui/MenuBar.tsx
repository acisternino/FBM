import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { COMMAND_LABELS, dispatchCommand, isCommandEnabled } from "../model/commands";
import type { CommandId } from "../keys/keymap";
import { formatShortcut } from "../keys/keymap";
import { isMacPlatform } from "../keys/platform";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";

interface MenuItemDef {
  type: "item";
  command: CommandId;
}

interface MenuSeparatorDef {
  type: "separator";
}

type MenuEntryDef = MenuItemDef | MenuSeparatorDef;

interface MenuDef {
  id: string;
  label: string;
  entries: MenuEntryDef[];
}

const MENUS: MenuDef[] = [
  {
    id: "file",
    label: "File",
    entries: [
      { type: "item", command: "file.open" },
      { type: "item", command: "file.save" },
      { type: "item", command: "file.saveAs" },
      { type: "separator" },
      { type: "item", command: "preferences.open" },
      { type: "separator" },
      { type: "item", command: "file.quit" },
    ],
  },
  {
    id: "help",
    label: "Help",
    entries: [{ type: "item", command: "help.about" }],
  },
];

export function MenuBar() {
  const store = useAppStoreApi();
  const state = useAppStore((s) => s);
  const isMac = useMemo(() => isMacPlatform(), []);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [focusedMenu, setFocusedMenu] = useState<string>("file");
  const menubarRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const focusFirstMenuItem = () => {
    if (!menuRef.current) return;
    const buttons = menuRef.current.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"]:not(:disabled)',
    );
    buttons[0]?.focus();
  };

  useEffect(() => {
    if (!openMenu) return;
    const timer = window.setTimeout(() => focusFirstMenuItem(), 0);
    return () => window.clearTimeout(timer);
  }, [openMenu]);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && menubarRef.current?.contains(target)) return;
      setOpenMenu(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [openMenu]);

  const closeMenu = (focusTrigger: boolean) => {
    const previous = openMenu;
    setOpenMenu(null);
    if (focusTrigger && previous) {
      const trigger = triggerRefs.current[previous];
      trigger?.focus();
    }
  };

  const handleTriggerKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    menu: MenuDef,
    menuIndex: number,
  ) => {
    const key = event.key;
    if (key === "ArrowRight" || key === "ArrowLeft") {
      event.stopPropagation();
      event.preventDefault();
      const delta = key === "ArrowRight" ? 1 : -1;
      const next = MENUS[(menuIndex + delta + MENUS.length) % MENUS.length];
      setFocusedMenu(next.id);
      if (openMenu) {
        setOpenMenu(next.id);
      } else {
        triggerRefs.current[next.id]?.focus();
      }
      return;
    }
    if (key === "ArrowDown" || key === "Enter" || key === " ") {
      event.stopPropagation();
      event.preventDefault();
      setFocusedMenu(menu.id);
      setOpenMenu(menu.id);
      return;
    }
    if (key === "Escape" && openMenu) {
      event.stopPropagation();
      event.preventDefault();
      closeMenu(true);
    }
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!openMenu) return;
    event.stopPropagation();
    const key = event.key;
    const menuIndex = MENUS.findIndex((m) => m.id === openMenu);
    const buttons = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)',
      ) ?? [],
    );
    const activeIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);

    if (key === "ArrowDown") {
      event.preventDefault();
      if (buttons.length > 0) buttons[(activeIndex + 1 + buttons.length) % buttons.length]?.focus();
      return;
    }
    if (key === "ArrowUp") {
      event.preventDefault();
      if (buttons.length > 0) buttons[(activeIndex - 1 + buttons.length) % buttons.length]?.focus();
      return;
    }
    if (key === "Home") {
      event.preventDefault();
      buttons[0]?.focus();
      return;
    }
    if (key === "End") {
      event.preventDefault();
      buttons[buttons.length - 1]?.focus();
      return;
    }
    if (key === "ArrowRight" || key === "ArrowLeft") {
      event.preventDefault();
      const delta = key === "ArrowRight" ? 1 : -1;
      const next = MENUS[(menuIndex + delta + MENUS.length) % MENUS.length];
      setFocusedMenu(next.id);
      setOpenMenu(next.id);
      return;
    }
    if (key === "Escape") {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (key === "Tab") {
      closeMenu(true);
      return;
    }
  };

  const activateCommand = (command: CommandId) => {
    const currentState = store.getState();
    if (!isCommandEnabled(command, currentState)) return;
    closeMenu(true);
    dispatchCommand(command, store);
  };

  return (
    <div
      className="menubar"
      role="menubar"
      aria-label="Application menu"
      data-testid="menubar"
      ref={menubarRef}
      onKeyDown={handleMenuKeyDown}
    >
      {MENUS.map((menu, menuIndex) => {
        const isOpen = openMenu === menu.id;
        return (
          <div className="menu-root" key={menu.id}>
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              tabIndex={focusedMenu === menu.id ? 0 : -1}
              className={`menu-trigger ${isOpen ? "open" : ""}`}
              data-testid={`menu-trigger-${menu.id}`}
              ref={(el) => {
                triggerRefs.current[menu.id] = el;
              }}
              onClick={() => {
                setFocusedMenu(menu.id);
                setOpenMenu((previous) => (previous === menu.id ? null : menu.id));
              }}
              onFocus={() => setFocusedMenu(menu.id)}
              onKeyDown={(event) => handleTriggerKeyDown(event, menu, menuIndex)}
            >
              {menu.label}
            </button>
            {isOpen && (
              <div
                className="menu-dropdown"
                role="menu"
                aria-label={menu.label}
                data-testid={`menu-${menu.id}`}
                ref={menuRef}
              >
                {menu.entries.map((entry, entryIndex) => {
                  if (entry.type === "separator") {
                    return (
                      <div
                        key={`sep-${entryIndex}`}
                        className="menu-separator"
                        role="separator"
                      />
                    );
                  }
                  const enabled = isCommandEnabled(entry.command, state);
                  const shortcut = formatShortcut(entry.command, isMac);
                  return (
                    <button
                      key={entry.command}
                      type="button"
                      role="menuitem"
                      className="menu-item"
                      data-testid={`menu-item-${entry.command}`}
                      disabled={!enabled}
                      aria-disabled={!enabled}
                      tabIndex={-1}
                      onClick={() => activateCommand(entry.command)}
                    >
                      <span className="menu-item-label">{COMMAND_LABELS[entry.command]}</span>
                      {shortcut && <span className="menu-shortcut">{shortcut}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
