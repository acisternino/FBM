/**
 * Identity generation hooks (plan §4, §7, §11): 12-char guids from
 * crypto.getRandomValues, monotonic high-water numeric IDs, and injectable
 * operation environments for deterministic tests.
 */
import type { OperationEnv } from "../../model/types";
import type { RawDocument } from "./raw";
import { GUID_RE, withRawField } from "./fields";

const GUID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
const GUID_LENGTH = 12;

function randomGuidCandidate(): string {
  const bytes = new Uint8Array(GUID_LENGTH);
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== "function") {
    throw new Error("Secure random source unavailable (crypto.getRandomValues).");
  }
  cryptoApi.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < GUID_LENGTH; i += 1) {
    out += GUID_ALPHABET[bytes[i] & 63];
  }
  return out;
}

/** Generates a fresh guid, retrying against `taken` when supplied. */
export function newGuid(taken?: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    const candidate = randomGuidCandidate();
    if (GUID_RE.test(candidate) && (!taken || !taken.has(candidate))) return candidate;
  }
  throw new Error("Unable to generate a unique guid.");
}

/** Monotonic high-water allocator: gaps are never reused. */
export function createIdAllocator(start: number): () => number {
  let next =
    typeof start === "number" && Number.isFinite(start) && start >= 1
      ? Math.trunc(start)
      : 1;
  return () => {
    if (!Number.isSafeInteger(next) || next < 1) {
      throw new Error("Numeric id space exhausted.");
    }
    const id = next;
    next += 1;
    return id;
  };
}

export function maxNumericIdFromRaw(raw: RawDocument): number {
  let max = 0;
  for (const occId of raw.order) {
    const id = raw.occurrences[occId].object.id;
    if (typeof id === "number" && Number.isSafeInteger(id) && id > max) {
      max = id;
    }
  }
  return max;
}

export function nextIdFromRaw(raw: RawDocument): number {
  return maxNumericIdFromRaw(raw) + 1;
}

export interface OperationEnvOptions {
  now?: () => number;
  nextId?: number;
  guidGenerator?: () => string;
}

/** Creates the production environment (or deterministic pieces for tests). */
export function createOperationEnv(options: OperationEnvOptions = {}): OperationEnv {
  const allocId = createIdAllocator(options.nextId ?? 1);
  const now = options.now ?? (() => Date.now() * 1000);
  const newGuidFn = (taken?: ReadonlySet<string>): string => {
    if (!options.guidGenerator) return newGuid(taken);
    for (let attempt = 0; attempt < 10000; attempt += 1) {
      const candidate = options.guidGenerator();
      if (GUID_RE.test(candidate) && (!taken || !taken.has(candidate))) return candidate;
    }
    throw new Error("Unable to generate a unique guid.");
  };
  return { now, newGuid: newGuidFn, allocId };
}

export interface FreshIdentityAllocation {
  guid: string;
  id: number;
  /** Safe high-water mark to store after the allocation succeeds. */
  nextHighWater: number;
}

/**
 * Allocates one fresh guid/id pair using the same retry and high-water rules as
 * subtree copy. The taken sets and returned high-water mark change only after
 * both identities succeed. All generator/allocator exceptions are converted to
 * a failed allocation so callers can reject the whole operation atomically.
 */
export function allocateFreshIdentity(
  env: OperationEnv,
  takenGuids: Set<string>,
  takenIds: Set<number>,
  nextHighWater: number,
): FreshIdentityAllocation | null {
  let guid: string | null = null;
  try {
    for (let attempt = 0; attempt < 1000; attempt += 1) {
      const candidate = env.newGuid(takenGuids);
      if (
        typeof candidate === "string" &&
        GUID_RE.test(candidate) &&
        !takenGuids.has(candidate)
      ) {
        guid = candidate;
        break;
      }
    }
  } catch {
    return null;
  }
  if (!guid || !Number.isSafeInteger(nextHighWater) || nextHighWater < 1) return null;

  let id: number | null = null;
  try {
    for (let attempt = 0; attempt < 500; attempt += 1) {
      const candidate = env.allocId();
      if (
        Number.isSafeInteger(candidate) &&
        candidate >= 1 &&
        candidate >= nextHighWater &&
        candidate < Number.MAX_SAFE_INTEGER &&
        !takenIds.has(candidate)
      ) {
        id = candidate;
        break;
      }
    }

    if (id === null) {
      let fallback = nextHighWater;
      while (takenIds.has(fallback)) {
        if (fallback >= Number.MAX_SAFE_INTEGER - 1) return null;
        fallback += 1;
      }
      if (
        !Number.isSafeInteger(fallback) ||
        fallback < 1 ||
        fallback >= Number.MAX_SAFE_INTEGER
      ) {
        return null;
      }
      id = fallback;
    }
  } catch {
    return null;
  }

  if (id === null || id >= Number.MAX_SAFE_INTEGER) return null;
  takenGuids.add(guid);
  takenIds.add(id);
  return { guid, id, nextHighWater: id + 1 };
}

export interface IdentityTakers {
  guids: Set<string>;
  ids: Set<number>;
}

/**
 * Regenerates guid/id on a cloned raw node using the supplied environment.
 * Used by the adapter copy hook; callers must add the returned values to
 * `taken` when copying multiple nodes.
 */
export function regenerateIdentity(
  clone: Record<string, unknown>,
  env: OperationEnv = createOperationEnv(),
  taken: IdentityTakers = { guids: new Set(), ids: new Set() },
): Record<string, unknown> {
  let guid = "";
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    const candidate = env.newGuid(taken.guids);
    if (GUID_RE.test(candidate) && !taken.guids.has(candidate)) {
      guid = candidate;
      break;
    }
  }
  if (!guid) throw new Error("Unable to generate a unique guid.");
  taken.guids.add(guid);

  let id = 0;
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    const candidate = env.allocId();
    if (Number.isSafeInteger(candidate) && candidate >= 1 && !taken.ids.has(candidate)) {
      id = candidate;
      break;
    }
  }
  if (!id) throw new Error("Unable to allocate a unique id.");
  taken.ids.add(id);

  let out = withRawField(clone, "guid", guid);
  out = withRawField(out, "id", id);
  return out;
}
