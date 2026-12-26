/// <reference types="vite/client" />

interface Window {
  __FBM_FAKE__?: {
    openedPaths: string[];
    saved: Array<{ path: string; content: string }>;
    backups?: Array<{ path: string; sourcePath: string; content: string }>;
    writeExternalContent?: (path: string, content: string) => void;
    readFile?: (path: string) => string | undefined;
    setNextSavePath?: (path: string | null) => void;
  };
  /** Playwright/browser-test hook to inject a fixture into the fake provider. */
  __FBM_FAKE_SAMPLE__?: string;
}
