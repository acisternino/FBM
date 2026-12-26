import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";
import { APP_VERSION } from "../generated/version";

export function AboutDialog() {
  const store = useAppStoreApi();
  const open = useAppStore((s) => s.aboutOpen);
  const okRef = useRef<HTMLButtonElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement as HTMLElement | null;
    okRef.current?.focus();
    return () => {
      const previous = previousFocus.current;
      if (previous && typeof previous.focus === "function") previous.focus();
    };
  }, [open]);

  if (!open) return null;

  const close = () => store.getState().closeAbout();

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      okRef.current?.focus();
    }
  };

  return (
    <div
      className="modal-backdrop"
      data-testid="about-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        className="modal-panel about-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        data-testid="about-dialog"
        tabIndex={-1}
      >
        <h2 id="about-title">FBM</h2>
        <p className="about-version">Version {APP_VERSION}</p>
        <p className="about-description">
          Editor for Firefox Places bookmarks-backup JSON files.
        </p>
        <p className="about-credits">
          Built with Wails, React and TypeScript. Released under the MIT License.
          <br />© 2026 Andrea Cisternino
        </p>
        <div className="modal-actions">
          <button
            ref={okRef}
            type="button"
            className="dialog-button primary"
            data-testid="about-ok"
            onClick={close}
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
