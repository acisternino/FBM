/**
 * Platform / modifier helpers (plan §9). Cmd on macOS, Ctrl elsewhere.
 */
export interface ModifierEvent {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export function isMacFromEnvironment(platform: string, userAgent: string): boolean {
  return /Mac|iPhone|iPad|iPod/i.test(`${platform} ${userAgent}`);
}

export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return isMacFromEnvironment(navigator.platform ?? "", navigator.userAgent ?? "");
}

export function hasPrimaryModifier(event: ModifierEvent, isMac: boolean): boolean {
  return isMac ? event.metaKey : event.ctrlKey;
}

export function primaryModifierName(isMac: boolean): string {
  return isMac ? "Cmd" : "Ctrl";
}
