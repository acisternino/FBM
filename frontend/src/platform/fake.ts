import {
  MINIMAL_PLACES_BACKUP_JSON,
  MINIMAL_PLACES_NODE_COUNT,
} from "../schema/places/fixtures/minimal";
import type {
  FileFingerprint,
  FileProvider,
  OpenedFile,
  SavedFile,
  SaveDocumentResponse,
  SaveRequest,
} from "./fileProvider";

export interface FakeSavedEntry {
  path: string;
  content: string;
}

export interface FakeBackupEntry {
  path: string;
  sourcePath: string;
  content: string;
}

export interface FakeProviderDebugInfo {
  openedPaths: string[];
  saved: FakeSavedEntry[];
  backups: FakeBackupEntry[];
  firefoxOpened: string[];
  /** Browser-test hooks to simulate external changes/overwrite targets. */
  writeExternalContent(path: string, content: string): void;
  readFile(path: string): string | undefined;
  setNextSavePath(path: string | null): void;
  /** Preferences hooks: seed before load, read stored raw string, fail next save. */
  seedPreferences(raw: string | null): void;
  readPreferences(): string | null;
  failNextPreferencesSave(): void;
  /** Firefox launcher hook: fail the next open without recording it. */
  failNextFirefoxOpen(): void;
}

export interface FakeFileProvider extends FileProvider {
  readonly debug: FakeProviderDebugInfo;
}

export const FAKE_SAMPLE_PATH = "/virtual/bookmarks-2026-12-26.json";
export const FAKE_COPY_PATH = "/virtual/bookmarks-copy.json";

interface FakeDiskEntry {
  content: string;
  mtime: string;
}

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

function fingerprintsEqual(a: FileFingerprint, b: FileFingerprint): boolean {
  return a.size === b.size && a.mtime === b.mtime && a.sha256 === b.sha256;
}

function makeOpenedFile(
  path: string,
  content: string,
  mtime: string,
): Promise<OpenedFile> {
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
  const injectedPreferences =
    typeof window !== "undefined"
      ? (window as Window & { __FBM_FAKE_PREFERENCES__?: string }).__FBM_FAKE_PREFERENCES__
      : undefined;
  let preferencesRaw: string | null = injectedPreferences ?? null;
  let failNextPreferencesSave = false;
  let failNextFirefoxOpen = false;

  const files = new Map<string, FakeDiskEntry>();
  files.set(FAKE_SAMPLE_PATH, {
    content: sampleContent,
    mtime: "2026-12-26T12:00:00Z",
  });
  const backedUp = new Set<string>();
  let clockTick = 0;
  const baseClock = Date.parse("2026-12-26T12:00:00Z");
  const nextMtime = () => {
    clockTick += 1;
    return new Date(baseClock + clockTick * 1000).toISOString();
  };
  let backupCounter = 0;
  let nextSavePath: string | null = FAKE_COPY_PATH;

  const debug: FakeProviderDebugInfo = {
    openedPaths: [],
    saved: [],
    backups: [],
    firefoxOpened: [],
    writeExternalContent(path, content) {
      files.set(path, { content, mtime: nextMtime() });
    },
    readFile(path) {
      return files.get(path)?.content;
    },
    setNextSavePath(path) {
      nextSavePath = path;
    },
    seedPreferences(raw) {
      preferencesRaw = raw;
    },
    readPreferences() {
      return preferencesRaw;
    },
    failNextPreferencesSave() {
      failNextPreferencesSave = true;
    },
    failNextFirefoxOpen() {
      failNextFirefoxOpen = true;
    },
  };

  const provider: FakeFileProvider = {
    debug,
    async openFile() {
      debug.openedPaths.push(FAKE_SAMPLE_PATH);
      const entry = files.get(FAKE_SAMPLE_PATH) ?? {
        content: sampleContent,
        mtime: "2026-12-26T12:00:00Z",
      };
      return makeOpenedFile(FAKE_SAMPLE_PATH, entry.content, entry.mtime);
    },
    async openStartup() {
      return null;
    },
    async openPath(path) {
      const entry = files.get(path);
      if (!entry) throw new Error(`open ${path}: file does not exist`);
      debug.openedPaths.push(path);
      return makeOpenedFile(path, entry.content, entry.mtime);
    },
    async chooseSavePath() {
      return nextSavePath ?? FAKE_COPY_PATH;
    },
    async saveDocument(request: SaveRequest): Promise<SaveDocumentResponse> {
      const existing = files.get(request.path);
      if (existing) {
        const current = await fakeFingerprint(existing.content, existing.mtime);
        if (request.expectedFingerprint) {
          if (
            !fingerprintsEqual(current, request.expectedFingerprint) &&
            !request.overwriteConfirmed
          ) {
            return {
              conflict: {
                kind: "external-change",
                path: request.path,
                message: "The file changed on disk since it was opened or last saved.",
                currentFingerprint: current,
              },
            };
          }
        } else if (!request.overwriteConfirmed) {
          return {
            conflict: {
              kind: "target-exists",
              path: request.path,
              message: "The target file already exists.",
              currentFingerprint: current,
            },
          };
        }
        if (!backedUp.has(request.path)) {
          backupCounter += 1;
          const stamp = new Date(baseClock + backupCounter * 1000)
            .toISOString()
            .replace(/[-:]/g, "")
            .replace(/\.\d{3}Z$/, "Z");
          debug.backups.push({
            path: `${request.path}.backup-${stamp}`,
            sourcePath: request.path,
            content: existing.content,
          });
          backedUp.add(request.path);
        }
      } else {
        if (request.expectedFingerprint && !request.overwriteConfirmed) {
          return {
            conflict: {
              kind: "external-change",
              path: request.path,
              message: "The file no longer exists on disk.",
              currentFingerprint: null,
            },
          };
        }
        backedUp.delete(request.path);
      }

      const mtime = nextMtime();
      files.set(request.path, { content: request.content, mtime });
      const saved: SavedFile = {
        path: request.path,
        fingerprint: await fakeFingerprint(request.content, mtime),
      };
      debug.saved.push({ path: request.path, content: request.content });
      if (request.isSaveAs) backedUp.delete(request.path);
      return { saved };
    },
    async saveCopy(content) {
      return provider.saveCopyToPath(FAKE_COPY_PATH, content);
    },
    async saveCopyToPath(path, content) {
      const mtime = nextMtime();
      files.set(path, { content, mtime });
      debug.saved.push({ path, content });
      const saved: SavedFile = {
        path,
        fingerprint: await fakeFingerprint(content, mtime),
      };
      return saved;
    },
    async loadPreferences() {
      return preferencesRaw ?? "";
    },
    async savePreferences(raw) {
      if (failNextPreferencesSave) {
        failNextPreferencesSave = false;
        throw new Error("simulated preferences save failure");
      }
      preferencesRaw = raw;
    },
    async openInFirefox(uri) {
      if (failNextFirefoxOpen) {
        failNextFirefoxOpen = false;
        throw new Error("simulated Firefox launch failure");
      }
      debug.firefoxOpened.push(uri);
    },
  };

  if (typeof window !== "undefined") {
    (window as Window & { __FBM_FAKE__?: FakeProviderDebugInfo }).__FBM_FAKE__ = debug;
  }
  return provider;
}

export { MINIMAL_PLACES_NODE_COUNT as FAKE_SAMPLE_NODE_COUNT };
