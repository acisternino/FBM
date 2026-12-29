import type {
  OpenedFile,
  SaveDocumentResponse,
  SaveRequest,
  SavedFile,
} from "../../bindings/FBM/internal/docsvc";

export type {
  FileFingerprint,
  OpenedFile,
  SaveConflict,
  SaveDocumentResponse,
  SaveRequest,
  SavedFile,
} from "../../bindings/FBM/internal/docsvc";

/**
 * Platform seam between the frontend and the thin Go file shell.
 * The Wails implementation uses native dialogs; the fake implementation is
 * used by Vitest and browser Playwright runs.
 */
export interface FileProvider {
  openFile(): Promise<OpenedFile | null>;
  openStartup(): Promise<OpenedFile | null>;
  openPath(path: string): Promise<OpenedFile | null>;
  chooseSavePath(defaultName: string): Promise<string | null>;
  saveDocument(request: SaveRequest): Promise<SaveDocumentResponse | null>;
  // Legacy low-level copy APIs kept for compatibility and low-level tests.
  saveCopy(content: string): Promise<SavedFile | null>;
  saveCopyToPath(path: string, content: string): Promise<SavedFile | null>;
  // Application preferences file transport (raw UTF-8 JSON).
  loadPreferences(): Promise<string>;
  savePreferences(raw: string): Promise<void>;
  // Native Firefox HTTP(S) launcher; document semantics stay in the frontend.
  openInFirefox(uri: string): Promise<void>;
}
