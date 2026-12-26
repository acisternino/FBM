import type { OpenedFile, SavedFile } from "../../bindings/fbm/internal/docsvc";

export type { FileFingerprint, OpenedFile, SavedFile } from "../../bindings/fbm/internal/docsvc";

/**
 * Platform seam between the frontend and the thin Go file shell.
 * The Wails implementation uses native dialogs; the fake implementation is
 * used by Vitest and browser Playwright runs.
 */
export interface FileProvider {
  openFile(): Promise<OpenedFile | null>;
  openStartup(): Promise<OpenedFile | null>;
  saveCopy(content: string): Promise<SavedFile | null>;
  saveCopyToPath(path: string, content: string): Promise<SavedFile | null>;
}
