import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { isAppDirty } from "../model/store";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";

export function UnsavedDialog() {
  const store = useAppStoreApi();
  const prompt = useAppStore((s) => s.unsavedPrompt);
  const state = useAppStore((s) => s);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const saveRef = useRef<HTMLButtonElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  const canSave = Boolean(
    state.history &&
      !state.repair &&
      state.history.present.validation.errors.length === 0 &&
      !state.pendingEditorError &&
      isAppDirty(state),
  );

  useEffect(() => {
    if (!prompt) return;
    previousFocus.current = document.activeElement as HTMLElement | null;
    if (canSave) saveRef.current?.focus();
    else cancelRef.current?.focus();
    return () => {
      const previous = previousFocus.current;
      if (previous && typeof previous.focus === "function") previous.focus();
    };
  }, [prompt, canSave]);

  if (!prompt) return null;

  const cancel = () => {
    void store.getState().resolveUnsavedPrompt("cancel");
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

  const actionLabel =
    prompt.action === "open" ? "before opening another file" : "before quitting";

  return (
    <div
      className="modal-backdrop"
      data-testid="unsaved-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) cancel();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={dialogRef}
        className="modal-panel unsaved-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="unsaved-title"
        data-testid="unsaved-dialog"
        tabIndex={-1}
      >
        <h2 id="unsaved-title">Unsaved changes</h2>
        <p className="modal-summary" data-testid="unsaved-message">
          Save changes to <strong>{prompt.fileName}</strong> {actionLabel}?
        </p>
        {!canSave && (
          <p className="field-warning" data-testid="unsaved-save-unavailable">
            The document cannot be saved right now. Discard changes or cancel.
          </p>
        )}
        <div className="modal-actions">
          <button
            ref={cancelRef}
            type="button"
            className="dialog-button"
            data-testid="unsaved-cancel"
            onClick={cancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="dialog-button"
            data-testid="unsaved-discard"
            onClick={() => void store.getState().resolveUnsavedPrompt("discard")}
          >
            Discard
          </button>
          <button
            ref={saveRef}
            type="button"
            className="dialog-button primary"
            data-testid="unsaved-save"
            disabled={!canSave}
            onClick={() => void store.getState().resolveUnsavedPrompt("save")}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
