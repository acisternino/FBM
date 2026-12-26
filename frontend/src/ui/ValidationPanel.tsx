import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { ValidationReport } from "../model/types";

export function ValidationPanel({
  validation,
  onClose,
}: {
  validation: ValidationReport;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocus.current = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => {
      const previous = previousFocus.current;
      if (previous && typeof previous.focus === "function") previous.focus();
    };
  }, []);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      closeRef.current?.focus();
    }
  };

  const errorCount = validation.errors.length;
  const warningCount = validation.warnings.length;

  return (
    <div
      className="modal-backdrop"
      data-testid="validation-panel-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        className="modal-panel validation-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="validation-panel-title"
        data-testid="validation-panel"
        tabIndex={-1}
      >
        <h2 id="validation-panel-title">Validation</h2>
        <p className="modal-summary">
          {errorCount} error{errorCount === 1 ? "" : "s"} · {warningCount} warning
          {warningCount === 1 ? "" : "s"}
        </p>
        <div className="validation-issues">
          {[...validation.errors, ...validation.warnings].length === 0 ? (
            <p className="inspector-hint">No validation issues.</p>
          ) : (
            [...validation.errors, ...validation.warnings].map((issue) => (
              <div
                key={issue.id}
                className={`validation-issue ${issue.severity}`}
                data-testid={`validation-issue-${issue.id}`}
              >
                <div className="validation-issue-head">
                  <span className="validation-severity">{issue.severity}</span>
                  <code>{issue.code}</code>
                </div>
                <div className="validation-issue-message">{issue.message}</div>
                <div className="validation-issue-path mono">
                  {issue.path || "/"}
                  {issue.occId ? ` · ${issue.occId}` : ""}
                </div>
              </div>
            ))
          )}
        </div>
        <div className="modal-actions">
          <button
            ref={closeRef}
            type="button"
            className="dialog-button"
            onClick={onClose}
            data-testid="validation-close"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
