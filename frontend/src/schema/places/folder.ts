/**
 * Canonical Firefox Places folder creation for the approved "New folder
 * inside" command. Other general node creation remains out of scope.
 */
import type { OperationEnv } from "../../model/types";
import { allocateFreshIdentity } from "./identity";
import { setOwn } from "./safe";

export interface CreatedFolder {
  guid: string;
  raw: Record<string, unknown>;
  nextHighWater: number;
}

/**
 * Creates one empty folder with fresh identities, the default title and
 * deterministic raw key order. `children` is omitted for empty folders.
 */
export function createFolder(
  index: number,
  now: number,
  env: OperationEnv,
  takenGuids: Set<string>,
  takenIds: Set<number>,
  nextHighWater: number,
): CreatedFolder | null {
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
  setOwn(raw, "title", "New folder");
  setOwn(raw, "index", index);
  setOwn(raw, "dateAdded", now);
  setOwn(raw, "lastModified", now);
  setOwn(raw, "id", identity.id);
  setOwn(raw, "typeCode", 2);
  setOwn(raw, "type", "text/x-moz-place-container");
  return { guid: identity.guid, raw, nextHighWater: identity.nextHighWater };
}
