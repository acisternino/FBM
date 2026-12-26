/**
 * Field inventory, edit validation and normalization helpers for Places nodes
 * (plan §10.2, §11, §7).
 */
import type { Kind, ValidationReport } from "../../model/types";
import { friendlyLabelForMarker } from "./kinds";
import { hasOwn, isRecord, setOwn } from "./safe";

export const GUID_RE = /^[A-Za-z0-9_-]{12}$/;
export const URI_RE = /^[A-Za-z][A-Za-z0-9+.\-]*:[^\s]*$/;
export const URI_SCHEME_RE = /^([A-Za-z][A-Za-z0-9+.\-]*):/;
export const TAG_MAX_LENGTH = 100;
export const TITLE_SOFT_WARNING_LENGTH = 4096;

export const KNOWN_FIELDS: readonly string[] = [
  "guid",
  "title",
  "uri",
  "tags",
  "iconUri",
  "type",
  "typeCode",
  "index",
  "dateAdded",
  "lastModified",
  "id",
  "root",
  "children",
];

export const KNOWN_FIELD_SET: ReadonlySet<string> = new Set(KNOWN_FIELDS);

export function isKnownField(key: string): boolean {
  return KNOWN_FIELD_SET.has(key);
}

export function isValidGuid(value: unknown): value is string {
  return typeof value === "string" && GUID_RE.test(value);
}

export function isValidUri(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && URI_RE.test(value);
}

export function getUriScheme(uri: string): string | undefined {
  const match = URI_SCHEME_RE.exec(uri);
  return match ? match[1].toLowerCase() : undefined;
}

export function isUnusualUriScheme(uri: string): boolean {
  const scheme = getUriScheme(uri);
  return scheme !== undefined && scheme !== "http" && scheme !== "https" && scheme !== "place";
}

export function isPlaceUri(uri: unknown): uri is string {
  return typeof uri === "string" && uri.toLowerCase().startsWith("place:");
}

/** Ascending Unicode code-point comparison (not UTF-16 code units). */
export function compareCodePoints(a: string, b: string): number {
  const ac = Array.from(a);
  const bc = Array.from(b);
  const len = Math.min(ac.length, bc.length);
  for (let i = 0; i < len; i += 1) {
    const av = ac[i].codePointAt(0) ?? 0;
    const bv = bc[i].codePointAt(0) ?? 0;
    if (av !== bv) return av < bv ? -1 : 1;
  }
  return ac.length === bc.length ? 0 : ac.length < bc.length ? -1 : 1;
}

export function sortTagsCodePoint(tags: readonly string[]): string[] {
  return [...tags].sort(compareCodePoints);
}

export interface TagCsvParseResult {
  /** Trimmed tokens, including empty/duplicate entries, for diagnostics. */
  tokens: string[];
  /** Trimmed non-empty unique sorted tags. */
  tags: string[];
  /** Canonical CSV representation. */
  canonical: string;
  hasEmptyToken: boolean;
  hasTooLongTag: boolean;
  hasDuplicates: boolean;
  isNonCanonical: boolean;
}

export function parseTagCsv(raw: string): TagCsvParseResult {
  const tokens = raw.split(",").map((t) => t.trim());
  const hasEmptyToken = tokens.some((t) => t.length === 0);
  const hasTooLongTag = tokens.some((t) => t.length > TAG_MAX_LENGTH);
  const nonEmpty = tokens.filter((t) => t.length > 0);
  const unique = Array.from(new Set(nonEmpty));
  const hasDuplicates = unique.length !== nonEmpty.length;
  const tags = sortTagsCodePoint(unique);
  const canonical = tags.join(",");
  const isNonCanonical = raw !== canonical;
  return {
    tokens,
    tags,
    canonical,
    hasEmptyToken,
    hasTooLongTag,
    hasDuplicates,
    isNonCanonical,
  };
}

export interface CanonicalTagListResult {
  ok: boolean;
  error?: string;
  tags: string[];
  /** Canonical CSV; "" means the tags key should be removed. */
  canonical: string;
}

export function canonicalizeTagList(input: readonly string[]): CanonicalTagListResult {
  const trimmed: string[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    if (typeof raw !== "string") {
      return { ok: false, error: "Tags must be strings.", tags: [], canonical: "" };
    }
    const tag = raw.trim();
    if (tag.length === 0) {
      return { ok: false, error: "Tags cannot be empty.", tags: [], canonical: "" };
    }
    if (tag.includes(",")) {
      return { ok: false, error: "Tags cannot contain commas.", tags: [], canonical: "" };
    }
    if (Array.from(tag).length > TAG_MAX_LENGTH) {
      return {
        ok: false,
        error: `Tags must be at most ${TAG_MAX_LENGTH} characters long.`,
        tags: [],
        canonical: "",
      };
    }
    if (seen.has(tag)) {
      return { ok: false, error: `Duplicate tag ${JSON.stringify(tag)}.`, tags: [], canonical: "" };
    }
    seen.add(tag);
    trimmed.push(tag);
  }
  const tags = sortTagsCodePoint(trimmed);
  return { ok: true, tags, canonical: tags.join(",") };
}

export interface FieldEditValidation {
  ok: boolean;
  error?: string;
  warning?: string;
  /** Canonical storage value; undefined means remove the field. */
  normalized?: unknown;
}

export function validateFieldEdit(
  kind: Kind,
  field: "title" | "uri" | "tags",
  value: unknown,
  options?: { isBuiltinRoot?: boolean; isReadOnly?: boolean; isOpaque?: boolean },
): FieldEditValidation {
  if (field === "title") {
    if (kind === "opaque" || options?.isOpaque) {
      return { ok: false, error: "Opaque node fields are read-only." };
    }
    if (kind === "separator") {
      return { ok: false, error: "Separator titles are read-only and must be empty." };
    }
    if (kind !== "bookmark" && kind !== "folder") {
      return { ok: false, error: "Title is not editable on this node kind." };
    }
    if (options?.isBuiltinRoot) {
      return { ok: false, error: "Built-in root titles are read-only." };
    }
    if (options?.isReadOnly) {
      return { ok: false, error: "This node is read-only." };
    }
    if (typeof value !== "string") {
      return { ok: false, error: "Title must be a string." };
    }
    const warning =
      value.length > TITLE_SOFT_WARNING_LENGTH
        ? `Title is very long (${value.length} characters).`
        : undefined;
    return { ok: true, warning, normalized: value };
  }

  if (field === "uri") {
    if (kind !== "bookmark" || options?.isReadOnly) {
      return { ok: false, error: "URI is only editable on bookmarks." };
    }
    if (typeof value !== "string" || value.length === 0) {
      return { ok: false, error: "URI must be a non-empty string." };
    }
    if (!URI_RE.test(value)) {
      return { ok: false, error: "URI must have a scheme and contain no whitespace." };
    }
    const warning = isUnusualUriScheme(value)
      ? `Scheme "${getUriScheme(value)}" is uncommon; Firefox may not handle it.`
      : undefined;
    return { ok: true, warning, normalized: value };
  }

  if (field === "tags") {
    if (kind !== "bookmark" || options?.isReadOnly) {
      return { ok: false, error: "Tags are only editable on bookmarks." };
    }
    let list: string[];
    if (Array.isArray(value)) {
      list = value as string[];
    } else if (typeof value === "string") {
      list = value === "" ? [] : value.split(",");
    } else if (value === null || value === undefined) {
      list = [];
    } else {
      return { ok: false, error: "Tags must be a list of strings." };
    }
    const result = canonicalizeTagList(list);
    if (!result.ok) return { ok: false, error: result.error };
    return {
      ok: true,
      normalized: result.canonical === "" ? undefined : result.canonical,
    };
  }

  return { ok: false, error: `Field "${field}" is not editable.` };
}

export function touchNodeRaw(raw: Record<string, unknown>, now: number): Record<string, unknown> {
  const dateAdded =
    typeof raw.dateAdded === "number" && Number.isFinite(raw.dateAdded) && raw.dateAdded >= 0
      ? raw.dateAdded
      : 0;
  const lastModified = Math.max(now, dateAdded);
  if (raw.lastModified === lastModified) return raw;
  const out: Record<string, unknown> = {};
  let replaced = false;
  for (const key of Object.keys(raw)) {
    if (key === "lastModified") {
      setOwn(out, key, lastModified);
      replaced = true;
    } else {
      setOwn(out, key, raw[key]);
    }
  }
  if (!replaced) setOwn(out, "lastModified", lastModified);
  return out;
}

/**
 * Adapter hook `touch(node, parents, now)` — mutates the supplied cloned raw
 * objects' lastModified timestamps, clamped to >= dateAdded.
 */
export function touch(
  node: Record<string, unknown>,
  parents: readonly (Record<string, unknown> | null | undefined)[],
  now: number,
): void {
  for (const target of [node, ...parents]) {
    if (!isRecord(target)) continue;
    const dateAdded =
      typeof target.dateAdded === "number" &&
      Number.isFinite(target.dateAdded) &&
      target.dateAdded >= 0
        ? target.dateAdded
        : 0;
    setOwn(target, "lastModified", Math.max(now, dateAdded));
  }
}

export function withRawField(
  raw: Record<string, unknown>,
  key: string,
  value: unknown,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let replaced = false;
  for (const k of Object.keys(raw)) {
    if (k === key) {
      setOwn(out, k, value);
      replaced = true;
    } else {
      setOwn(out, k, raw[k]);
    }
  }
  if (!replaced) setOwn(out, key, value);
  return out;
}

export function withoutRawField(
  raw: Record<string, unknown>,
  key: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(raw)) {
    if (k !== key) setOwn(out, k, raw[k]);
  }
  return out;
}

export interface FieldDescriptor {
  key: string;
  label: string;
  editable: boolean;
  input: "text" | "url" | "tags" | "readonly" | "json";
  section: "editable" | "managed" | "extra";
  hiddenInAdvanced?: boolean;
  note?: string;
}

/**
 * Schema adapter field descriptors for the inspector (plan §10.2). Built-in
 * friendly labels are derived from the root marker, not the stored title.
 */
export function getFieldDescriptors(
  kind: Kind,
  rawOrOptions?: Record<string, unknown> | { isBuiltinRoot?: boolean; raw?: Record<string, unknown> },
): FieldDescriptor[] {
  const options =
    isRecord(rawOrOptions) && (hasOwn(rawOrOptions, "isBuiltinRoot") || hasOwn(rawOrOptions, "raw"))
      ? (rawOrOptions as { isBuiltinRoot?: boolean; raw?: Record<string, unknown> })
      : { raw: rawOrOptions as Record<string, unknown> | undefined };
  const raw = options.raw ?? {};
  const builtinLabel = friendlyLabelForMarker(raw.root);
  const isBuiltinRoot = options.isBuiltinRoot ?? Boolean(builtinLabel);
  const descriptors: FieldDescriptor[] = [];

  descriptors.push({
    key: "title",
    label: isBuiltinRoot ? "Built-in root" : "Title",
    editable: !isBuiltinRoot && (kind === "bookmark" || kind === "folder"),
    input: isBuiltinRoot || kind === "separator" || kind === "opaque" ? "readonly" : "text",
    section: "editable",
    note: isBuiltinRoot
      ? `Friendly label: ${builtinLabel ?? "Built-in root"} (stored title is untouched)`
      : kind === "separator"
        ? "Separators have an empty title"
        : undefined,
  });

  if (kind === "bookmark") {
    descriptors.push({
      key: "uri",
      label: "URI",
      editable: true,
      input: "url",
      section: "editable",
      note: typeof raw.uri === "string" && raw.uri.toLowerCase().startsWith("place:")
        ? "Advanced Firefox query syntax"
        : undefined,
    });
    descriptors.push({
      key: "tags",
      label: "Tags",
      editable: true,
      input: "tags",
      section: "editable",
    });
  }

  descriptors.push(
    { key: "type", label: "Type", editable: false, input: "readonly", section: "managed" },
    { key: "typeCode", label: "Type code", editable: false, input: "readonly", section: "managed" },
    { key: "dateAdded", label: "Added", editable: false, input: "readonly", section: "managed" },
    { key: "lastModified", label: "Modified", editable: false, input: "readonly", section: "managed" },
  );

  if (hasOwn(raw, "root") || isBuiltinRoot) {
    descriptors.push({
      key: "root",
      label: "Built-in root",
      editable: false,
      input: "readonly",
      section: "managed",
      note: friendlyLabelForMarker(raw.root)
        ? `Built-in root: ${friendlyLabelForMarker(raw.root)}`
        : undefined,
    });
  }
  if (kind === "bookmark") {
    descriptors.push({
      key: "iconUri",
      label: "Icon URI",
      editable: false,
      input: "readonly",
      section: "managed",
    });
  }
  descriptors.push(
    { key: "guid", label: "GUID", editable: false, input: "readonly", section: "managed", hiddenInAdvanced: true },
    { key: "id", label: "Legacy ID", editable: false, input: "readonly", section: "managed", hiddenInAdvanced: true },
    { key: "index", label: "Index", editable: false, input: "readonly", section: "managed", hiddenInAdvanced: true },
  );

  for (const key of Object.keys(raw)) {
    if (!KNOWN_FIELD_SET.has(key)) {
      descriptors.push({
        key,
        label: key,
        editable: false,
        input: "json",
        section: "extra",
      });
    }
  }
  return descriptors;
}

export function issueCounts(report: ValidationReport): { errors: number; warnings: number } {
  return { errors: report.errors.length, warnings: report.warnings.length };
}
