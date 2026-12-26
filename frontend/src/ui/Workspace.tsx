import type { CSSProperties } from "react";
import { useAppStore } from "./AppStoreContext";
import { Inspector } from "./Inspector";
import { Pane } from "./Pane";
import { Splitter } from "./Splitter";

function RepairPlaceholder() {
  const repair = useAppStore((s) => s.repair);
  if (!repair) return null;
  const errors = repair.validation.errors;
  return (
    <div className="repair-placeholder" data-testid="repair-placeholder">
      <h2>
        Repair mode — {errors.length} error{errors.length === 1 ? "" : "s"}
      </h2>
      <p className="repair-note">
        The document opened in repair mode. Nothing has been rewritten; fix the issues below
        with explicit repairs before saving.
      </p>
      <ul className="repair-issue-list">
        {errors.map((issue) => (
          <li key={issue.id}>
            <code>{issue.code}</code> {issue.message}
            <span className="mono"> {issue.path || "/"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Workspace() {
  const splitRatio = useAppStore((s) => s.splitRatio);
  const repair = useAppStore((s) => s.repair);
  const hasDoc = useAppStore((s) => Boolean(s.history));

  const style = {
    "--left-grow": String(splitRatio),
    "--right-grow": String(1 - splitRatio),
  } as CSSProperties;

  return (
    <main className="workspace" data-testid="workspace">
      <div className="panes-area" data-testid="panes-area" style={style}>
        {repair && !hasDoc ? (
          <RepairPlaceholder />
        ) : (
          <>
            <Pane paneId="left" />
            <Splitter />
            <Pane paneId="right" />
          </>
        )}
      </div>
      <Inspector />
    </main>
  );
}
