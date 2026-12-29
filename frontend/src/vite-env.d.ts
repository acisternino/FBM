/// <reference types="vite/client" />

interface Window {
  __FBM_FAKE__?: {
    openedPaths: string[];
    saved: Array<{ path: string; content: string }>;
    backups?: Array<{ path: string; sourcePath: string; content: string }>;
    firefoxOpened: string[];
    failNextFirefoxOpen?: () => void;
    writeExternalContent?: (path: string, content: string) => void;
    readFile?: (path: string) => string | undefined;
    setNextSavePath?: (path: string | null) => void;
    seedPreferences?: (raw: string | null) => void;
    readPreferences?: () => string | null;
    failNextPreferencesSave?: () => void;
  };
  /** Playwright/browser-test hooks to inject fixtures into the fake provider. */
  __FBM_FAKE_SAMPLE__?: string;
  __FBM_FAKE_PREFERENCES__?: string;
}
