import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";

export function SaveConflictDialog() {
  const store = useAppStoreApi();
  const conflict = useAppStore((s) => s.saveConflict);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!conflict) return;
    previousFocus.current = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    return () => {
      const previous = previousFocus.current;
      if (previous && typeof previous.focus === "function") previous.focus();
    };
  }, [conflict]);

  if (!conflict) return null;

  const cancel = () => {
    void store.getState().resolveSaveConflict("cancel");
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
      return;
    }
    if (event.key === "Tab") {
      const buttons = Array.from(
        dialogRef.current?.querySelectorAll<HTMLButtonElement>(
          "button:not(:disabled)",
        ) ?? [],
      );
      if (buttons.length === 0) return;
      event.preventDefault();
      const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const delta = event.shiftKey ? -1 : 1;
      const next = buttons[(currentIndex + delta + buttons.length) % buttons.length];
      next?.focus();
    }
  };

  const isExternal = conflict.kind === "external-change";

  return (
    <div
      className="modal-backdrop"
      data-testid="save-conflict-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) cancel();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={dialogRef}
        className="modal-panel save-conflict-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-conflict-title"
        data-testid="save-conflict-dialog"
        data-kind={conflict.kind}
        tabIndex={-1}
      >
        <h2 id="save-conflict-title">
          {isExternal ? "File changed on disk" : "Overwrite existing file?"}
        </h2>
        <p className="modal-summary" data-testid="save-conflict-message">
          {isExternal
            ? `${conflict.path} changed on disk since it was opened or last saved. Reload the file from disk, overwrite it anyway, or cancel.`
            : `${conflict.path} already exists. Overwriting creates a timestamped backup first, then replaces the file atomically.`}
        </p>
        {conflict.currentFingerprint && (
          <p className="field-note mono" data-testid="save-conflict-fingerprint">
            on-disk sha256: {conflict.currentFingerprint.sha256.slice(0, 16)}… ·{" "}
            {conflict.currentFingerprint.size.toLocaleString("en-US")} bytes
          </p>
        )}
        <div className="modal-actions">
          <button
            ref={cancelRef}
            type="button"
            className="dialog-button"
            data-testid="save-conflict-cancel"
            onClick={cancel}
          >
            Cancel
          </button>
          {isExternal && (
            <button
              type="button"
              className="dialog-button"
              data-testid="save-conflict-reload"
              onClick={() => void store.getState().resolveSaveConflict("reload")}
            >
              Reload from disk
            </button>
          )}
          <button
            type="button"
            className="dialog-button primary"
            data-testid="save-conflict-overwrite"
            onClick={() => void store.getState().resolveSaveConflict("overwrite")}
          >
            Overwrite anyway
          </button>
        </div>
      </div>
    </div>
  );
}
