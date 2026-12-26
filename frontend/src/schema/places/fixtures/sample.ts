/** Node-only access to the shared synthetic Places fixture used by tests. */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function findSampleFile(): string {
  // Vitest normally runs with frontend/ as cwd; also support invocation from
  // the repository root. import.meta.url is rewritten to HTTP in jsdom.
  const candidates = [
    resolve(process.cwd(), "testdata/bookmarks-sample.json"),
    resolve(process.cwd(), "../testdata/bookmarks-sample.json"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`Synthetic sample fixture not found; tried ${candidates.join(", ")}`);
}

export const SAMPLE_FILE = findSampleFile();
export const SAMPLE_JSON = readFileSync(SAMPLE_FILE, "utf8");

export const SAMPLE_NODE_COUNT = 300;
export const SAMPLE_KIND_COUNTS = {
  folder: 20,
  bookmark: 268,
  separator: 12,
} as const;
export const SAMPLE_NEXT_ID = 8150;
export const SAMPLE_MAX_DEPTH = 6;
