import {
  MINIMAL_PLACES_BACKUP_JSON,
  MINIMAL_PLACES_NODE_COUNT,
} from "../schema/places/fixtures/minimal";
import type { FileFingerprint, FileProvider, OpenedFile, SavedFile } from "./fileProvider";

export interface FakeSavedEntry {
  path: string;
  content: string;
}

export interface FakeProviderDebugInfo {
  openedPaths: string[];
  saved: FakeSavedEntry[];
}

export interface FakeFileProvider extends FileProvider {
  readonly debug: FakeProviderDebugInfo;
}

export const FAKE_SAMPLE_PATH = "/virtual/bookmarks-2026-12-26.json";
export const FAKE_COPY_PATH = "/virtual/bookmarks-copy.json";

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("WebCrypto SHA-256 is unavailable in this environment.");
  }
  const digest = await subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function fakeFingerprint(content: string, mtime: string): Promise<FileFingerprint> {
  return {
    size: new TextEncoder().encode(content).length,
    mtime,
    sha256: await sha256Hex(content),
  };
}

function makeOpenedFile(path: string, content: string, mtime: string): Promise<OpenedFile> {
  return fakeFingerprint(content, mtime).then((fingerprint) => ({ path, content, fingerprint }));
}

/**
 * In-memory provider for browser QA and component tests. It exposes its saved
 * payloads on `window.__FBM_FAKE__` so Playwright can assert on exact bytes.
 */
export function createFakeFileProvider(options?: { sampleContent?: string }): FakeFileProvider {
  const injectedSample =
    typeof window !== "undefined"
      ? (window as Window & { __FBM_FAKE_SAMPLE__?: string }).__FBM_FAKE_SAMPLE__
      : undefined;
  const sampleContent = options?.sampleContent ?? injectedSample ?? MINIMAL_PLACES_BACKUP_JSON;
  const debug: FakeProviderDebugInfo = { openedPaths: [], saved: [] };

  const provider: FakeFileProvider = {
    debug,
    async openFile() {
      debug.openedPaths.push(FAKE_SAMPLE_PATH);
      return makeOpenedFile(FAKE_SAMPLE_PATH, sampleContent, "2026-12-26T12:00:00Z");
    },
    async openStartup() {
      return null;
    },
    async saveCopy(content) {
      return provider.saveCopyToPath(FAKE_COPY_PATH, content);
    },
    async saveCopyToPath(path, content) {
      debug.saved.push({ path, content });
      const saved: SavedFile = {
        path,
        fingerprint: await fakeFingerprint(content, "2026-12-26T12:05:00Z"),
      };
      return saved;
    },
  };

  if (typeof window !== "undefined") {
    (window as Window & { __FBM_FAKE__?: FakeProviderDebugInfo }).__FBM_FAKE__ = debug;
  }
  return provider;
}

export { MINIMAL_PLACES_NODE_COUNT as FAKE_SAMPLE_NODE_COUNT };
