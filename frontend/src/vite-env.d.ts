/// <reference types="vite/client" />

interface Window {
  __FBM_FAKE__?: {
    openedPaths: string[];
    saved: Array<{ path: string; content: string }>;
  };
  /** Playwright/browser-test hook to inject a fixture into the fake provider. */
  __FBM_FAKE_SAMPLE__?: string;
}
