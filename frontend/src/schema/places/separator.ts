/**
 * Canonical Firefox Places separator creation for the explicitly approved
 * "Add separator below" command. Other general node creation remains out of scope.
 */
import type { OperationEnv } from "../../model/types";
import { allocateFreshIdentity } from "./identity";
import { setOwn } from "./safe";

export interface CreatedSeparator {
  guid: string;
  raw: Record<string, unknown>;
  nextHighWater: number;
}

/** Creates one separator with fresh identities and deterministic raw key order. */
export function createSeparator(
  index: number,
  now: number,
  env: OperationEnv,
  takenGuids: Set<string>,
  takenIds: Set<number>,
  nextHighWater: number,
): CreatedSeparator | null {
  if (
    !Number.isSafeInteger(index) ||
    index < 0 ||
    !Number.isSafeInteger(now) ||
    now < 0
  ) {
    return null;
  }
  const identity = allocateFreshIdentity(env, takenGuids, takenIds, nextHighWater);
  if (!identity) return null;

  const raw: Record<string, unknown> = {};
  setOwn(raw, "guid", identity.guid);
  setOwn(raw, "title", "");
  setOwn(raw, "index", index);
  setOwn(raw, "dateAdded", now);
  setOwn(raw, "lastModified", now);
  setOwn(raw, "id", identity.id);
  setOwn(raw, "typeCode", 3);
  setOwn(raw, "type", "text/x-moz-place-separator");
  return { guid: identity.guid, raw, nextHighWater: identity.nextHighWater };
}
