import type { Kind } from "../../model/types";
import { hasOwn } from "./safe";

export const TYPE_BOOKMARK = "text/x-moz-place";
export const TYPE_FOLDER = "text/x-moz-place-container";
export const TYPE_SEPARATOR = "text/x-moz-place-separator";

export const TYPE_CODE_BY_KIND = {
  bookmark: 1,
  folder: 2,
  separator: 3,
} as const;

function nullProtoRecord<T>(entries: Array<[string, T]>): Readonly<Record<string, T>> {
  const out: Record<string, T> = Object.create(null) as Record<string, T>;
  for (const [key, value] of entries) out[key] = value;
  return Object.freeze(out);
}

export const KIND_BY_TYPE: Readonly<Record<string, Kind>> = nullProtoRecord([
  [TYPE_BOOKMARK, "bookmark"],
  [TYPE_FOLDER, "folder"],
  [TYPE_SEPARATOR, "separator"],
]);

export const DOCUMENT_ROOT_GUID = "root________";

export interface BuiltinRootInfo {
  guid: string;
  marker: string;
  label: string;
}

export const DOCUMENT_ROOT_INFO: BuiltinRootInfo = {
  guid: DOCUMENT_ROOT_GUID,
  marker: "placesRoot",
  label: "Places",
};

export const BUILTIN_FOLDER_ROOTS: readonly BuiltinRootInfo[] = [
  { guid: "menu________", marker: "bookmarksMenuFolder", label: "Bookmarks Menu" },
  { guid: "toolbar_____", marker: "toolbarFolder", label: "Bookmarks Toolbar" },
  { guid: "unfiled_____", marker: "unfiledBookmarksFolder", label: "Other Bookmarks" },
  { guid: "mobile______", marker: "mobileFolder", label: "Mobile Bookmarks" },
];

export const ALL_BUILTIN_ROOTS: readonly BuiltinRootInfo[] = [
  DOCUMENT_ROOT_INFO,
  ...BUILTIN_FOLDER_ROOTS,
];

export const BUILTIN_GUID_TO_MARKER: Readonly<Record<string, string>> = nullProtoRecord(
  ALL_BUILTIN_ROOTS.map((root) => [root.guid, root.marker]),
);

export const BUILTIN_MARKER_TO_GUID: Readonly<Record<string, string>> = nullProtoRecord(
  ALL_BUILTIN_ROOTS.map((root) => [root.marker, root.guid]),
);

export const BUILTIN_MARKER_TO_LABEL: Readonly<Record<string, string>> = nullProtoRecord(
  ALL_BUILTIN_ROOTS.map((root) => [root.marker, root.label]),
);

export function isKnownType(type: unknown): type is string {
  return typeof type === "string" && hasOwn(KIND_BY_TYPE, type);
}

export function getKindFromObject(raw: Record<string, unknown>): Kind {
  const type = raw.type;
  if (typeof type === "string" && hasOwn(KIND_BY_TYPE, type)) {
    return KIND_BY_TYPE[type];
  }
  return "opaque";
}

export function expectedTypeCode(kind: Kind): number | undefined {
  if (kind === "bookmark") return 1;
  if (kind === "folder") return 2;
  if (kind === "separator") return 3;
  return undefined;
}

export function expectedTypeForCode(typeCode: number): string | undefined {
  if (typeCode === 1) return TYPE_BOOKMARK;
  if (typeCode === 2) return TYPE_FOLDER;
  if (typeCode === 3) return TYPE_SEPARATOR;
  return undefined;
}

export function isBuiltinGuid(guid: string): boolean {
  return hasOwn(BUILTIN_GUID_TO_MARKER, guid);
}

export function isBuiltinFolderGuid(guid: string): boolean {
  return BUILTIN_FOLDER_ROOTS.some((root) => root.guid === guid);
}

export function isBuiltinMarker(marker: string): boolean {
  return hasOwn(BUILTIN_MARKER_TO_GUID, marker);
}

export function isBuiltinRootObject(raw: Record<string, unknown>): boolean {
  return typeof raw.root === "string" && isBuiltinMarker(raw.root);
}

export function isBuiltinFolderObject(raw: Record<string, unknown>): boolean {
  return (
    typeof raw.root === "string" &&
    BUILTIN_FOLDER_ROOTS.some((root) => root.marker === raw.root)
  );
}

export function friendlyLabelForMarker(marker: unknown): string | undefined {
  return typeof marker === "string" && hasOwn(BUILTIN_MARKER_TO_LABEL, marker)
    ? BUILTIN_MARKER_TO_LABEL[marker]
    : undefined;
}
