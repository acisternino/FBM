import type { CSSProperties } from "react";
import { useAppStore } from "./AppStoreContext";
import { Inspector } from "./Inspector";
import { Pane } from "./Pane";
import { Splitter } from "./Splitter";
import { RepairPanel } from "./RepairPanel";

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
          <RepairPanel />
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
