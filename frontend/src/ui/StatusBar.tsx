import { useMemo, useState } from "react";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";
import { ValidationPanel } from "./ValidationPanel";

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? singular : pluralForm}`;
}

export function StatusBar() {
  const store = useAppStoreApi();
  const doc = useAppStore((s) => s.history?.present ?? null);
  const history = useAppStore((s) => s.history);
  const repair = useAppStore((s) => s.repair);
  const view = useAppStore((s) => s.view);
  const status = useAppStore((s) => s.status);
  const persistentStatus = useAppStore((s) => s.persistentStatus);
  const [validationOpen, setValidationOpen] = useState(false);

  const counts = useMemo(() => {
    if (!doc) return null;
    let folders = 0;
    let bookmarks = 0;
    let separators = 0;
    for (const node of Object.values(doc.nodes)) {
      if (node.kind === "folder") folders += 1;
      else if (node.kind === "bookmark") bookmarks += 1;
      else if (node.kind === "separator") separators += 1;
    }
    return { total: Object.keys(doc.nodes).length, folders, bookmarks, separators };
  }, [doc?.nodes]);

  const validation = repair?.validation ?? doc?.validation ?? null;
  const errorCount = validation?.errors.length ?? 0;
  const warningCount = validation?.warnings.length ?? 0;
  const hasIssues = errorCount + warningCount > 0;
  const validationText = [
    errorCount > 0 ? plural(errorCount, "error") : "",
    warningCount > 0 ? plural(warningCount, "warning") : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const activePane = view.activePane;
  const activeName = activePane === "left" ? "Left" : "Right";
  const selectionCount = view.panes[activePane].selection.length;
  const selectionText = selectionCount === 0 ? "none" : `${selectionCount} selected`;

  const filePath = doc?.filePath ?? repair?.filePath ?? null;
  const fingerprint = doc?.fingerprint ?? repair?.fingerprint ?? null;
  const basename = filePath ? filePath.split(/[\\/]/).pop() || filePath : "No file";
  const fileTooltip =
    filePath && fingerprint
      ? `${filePath} (${fingerprint.size.toLocaleString("en-US")} bytes)`
      : filePath ?? undefined;
  const dirty = history ? history.revision !== history.savedRevision : false;

  const countsTitle = counts
    ? `${counts.total.toLocaleString("en-US")} nodes · ${counts.folders.toLocaleString("en-US")} folders · ${counts.bookmarks.toLocaleString("en-US")} bookmarks · ${counts.separators.toLocaleString("en-US")} separators`
    : undefined;

  return (
    <>
      <footer className="statusbar" data-testid="statusbar">
        <div className="status-left">
          {persistentStatus && (
            <span className="status-persistent" data-testid="repair-status">
              {persistentStatus}
            </span>
          )}
          <span
            className={`status-message ${status?.kind === "error" ? "error" : ""}`}
            data-testid="status-message"
            role="status"
            aria-live="polite"
          >
            {status?.text ?? (persistentStatus ? "" : "Ready")}
          </span>
        </div>
        <div className="status-right">
          <span
            className="status-segment status-file"
            data-testid="status-file"
            title={fileTooltip ?? undefined}
          >
            <span className="status-filename">{basename}</span>
            {dirty && (
              <span className="status-dirty" data-testid="dirty-marker">
                ● Modified
              </span>
            )}
          </span>
          {counts && (
            <span
              className="status-segment status-counts"
              data-testid="status-counts"
              title={countsTitle}
            >
              {counts.total.toLocaleString("en-US")} nodes ·{" "}
              {counts.folders.toLocaleString("en-US")} folders ·{" "}
              {counts.bookmarks.toLocaleString("en-US")} bookmarks ·{" "}
              {counts.separators.toLocaleString("en-US")} separators
            </span>
          )}
          <span className="status-segment status-selection" data-testid="status-selection">
            {activeName}: {selectionText}
          </span>
          {hasIssues && (
            <button
              type="button"
              className="status-segment validation-badge"
              data-testid="validation-badge"
              title={`${errorCount} errors · ${warningCount} warnings — open validation panel`}
              onClick={() => {
                store.getState().clearStatus();
                setValidationOpen(true);
              }}
            >
              {validationText}
            </button>
          )}
        </div>
      </footer>
      {validationOpen && validation && (
        <ValidationPanel validation={validation} onClose={() => setValidationOpen(false)} />
      )}
    </>
  );
}
