import { useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { DeletePlan } from "../model/delete";
import {
  deleteDialogSummary,
  deleteKindBreakdown,
  deleteReferenceWarning,
  deleteUndoHint,
} from "../model/deletePresentation";
import { isMacPlatform } from "../keys/platform";

export interface DeleteConfirmDialogProps {
  plan: DeletePlan;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteConfirmDialog({
  plan,
  onCancel,
  onConfirm,
}: DeleteConfirmDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const isMac = useMemo(() => isMacPlatform(), []);
  const warning = deleteReferenceWarning(plan.placeReferenceCount, false);
  const describedBy = [
    "delete-confirm-summary",
    "delete-confirm-breakdown",
    warning ? "delete-confirm-warning" : null,
    "delete-confirm-undo",
  ]
    .filter(Boolean)
    .join(" ");

  useEffect(() => {
    if (!previousFocus.current) {
      previousFocus.current = document.activeElement as HTMLElement | null;
    }
    cancelRef.current?.focus();
    return () => {
      const previous = previousFocus.current;
      if (previous?.isConnected) {
        previous.focus();
        return;
      }
      document
        .querySelector<HTMLElement>('.pane[data-active="true"] [data-pane-tree]')
        ?.focus({ preventScroll: true });
    };
  }, []);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
      return;
    }
    if (event.key !== "Tab") return;
    const buttons = Array.from(
      dialogRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [],
    );
    if (buttons.length === 0) return;
    event.preventDefault();
    const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const delta = event.shiftKey ? -1 : 1;
    const nextIndex = (currentIndex + delta + buttons.length) % buttons.length;
    buttons[nextIndex]?.focus();
  };

  return (
    <div
      className="modal-backdrop"
      data-testid="delete-confirm-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={dialogRef}
        className="modal-panel delete-confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-confirm-title"
        aria-describedby={describedBy}
        data-testid="delete-confirm-dialog"
        tabIndex={-1}
      >
        <h2 id="delete-confirm-title">Delete large selection?</h2>
        <p
          id="delete-confirm-summary"
          className="modal-summary"
          data-testid="delete-confirm-summary"
        >
          {deleteDialogSummary(plan)}
        </p>
        <p
          id="delete-confirm-breakdown"
          className="modal-summary"
          data-testid="delete-confirm-breakdown"
        >
          Kind breakdown: {deleteKindBreakdown(plan)}.
        </p>
        {warning && (
          <p
            id="delete-confirm-warning"
            className="modal-summary delete-warning"
            data-testid="delete-confirm-warning"
          >
            {warning}
          </p>
        )}
        <p id="delete-confirm-undo" className="modal-summary">
          {deleteUndoHint(isMac)}
        </p>
        <div className="modal-actions">
          <button
            ref={cancelRef}
            type="button"
            className="dialog-button"
            data-testid="delete-cancel"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="dialog-button danger"
            data-testid="delete-confirm"
            onClick={onConfirm}
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}
