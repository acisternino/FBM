/// <reference types="vite/client" />

interface Window {
  __FBM_FAKE__?: {
    openedPaths: string[];
    saved: Array<{ path: string; content: string }>;
  };
}
