import { useEffect, useMemo, useRef } from "react";
import type { DocNode } from "../model/types";
import { getCommandTargets } from "../model/selection";
import {
  describeNodeForInspector,
  type InspectorNodeView,
} from "../schema/places/adapter";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";
import { PanelCollapseIcon, PanelExpandIcon } from "./icons";

function prettyValue(value: unknown): string {
  try {
    const json = JSON.stringify(value, null, 2);
    return json === undefined ? String(value) : json;
  } catch {
    return String(value);
  }
}

function SingleNodeInspector({
  node,
  view,
  titleInputRef,
}: {
  node: DocNode;
  view: InspectorNodeView;
  titleInputRef: React.RefObject<HTMLInputElement>;
}) {
  return (
    <form className="property-form" onSubmit={(event) => event.preventDefault()}>
      <div className="inspector-kind-row">
        <span className={`kind-badge kind-${node.kind}`}>{view.kindLabel}</span>
      </div>

      <label className="field">
        <span className="field-label">{view.titleLabel}</span>
        <input
          ref={titleInputRef}
          className="field-input"
          data-testid="inspector-title"
          aria-label="Title"
          type="text"
          readOnly
          aria-readonly="true"
          value={view.titleValue}
          placeholder={node.kind === "separator" ? "Separator title is empty" : undefined}
        />
        {view.titleNote && <span className="field-note">{view.titleNote}</span>}
      </label>

      {view.uri && (
        <label className="field">
          <span className="field-label">URI</span>
          <input
            className="field-input mono"
            data-testid="inspector-uri"
            aria-label="URI"
            type="text"
            readOnly
            aria-readonly="true"
            value={view.uri.value}
          />
          {view.uri.note && <span className="field-note">{view.uri.note}</span>}
        </label>
      )}

      {view.tags && (
        <label className="field">
          <span className="field-label">Tags</span>
          <input
            className="field-input"
            data-testid="inspector-tags"
            aria-label="Tags"
            type="text"
            readOnly
            aria-readonly="true"
            value={view.tags.value}
            placeholder="No tags"
          />
        </label>
      )}

      <dl className="managed-fields">
        <dt>Type</dt>
        <dd data-testid="inspector-type">{view.kindLabel}</dd>
        <dt>Added</dt>
        <dd>
          <time title={view.added.raw} data-testid="inspector-date-added">
            {view.added.local}
          </time>
        </dd>
        <dt>Modified</dt>
        <dd>
          <time title={view.modified.raw} data-testid="inspector-last-modified">
            {view.modified.local}
          </time>
        </dd>
        {view.showRoot && (
          <>
            <dt>Root</dt>
            <dd>Built-in root: {view.rootLabel}</dd>
          </>
        )}
        {view.emptyFolder && (
          <>
            <dt>Children</dt>
            <dd className="field-note">empty folder</dd>
          </>
        )}
      </dl>

      <details className="inspector-section">
        <summary>Advanced</summary>
        <dl className="managed-fields mono">
          <dt>guid</dt>
          <dd className="selectable">{view.advanced.guid}</dd>
          <dt>id</dt>
          <dd className="selectable">{view.advanced.id}</dd>
          <dt>index</dt>
          <dd className="selectable">{view.advanced.index}</dd>
        </dl>
      </details>

      {view.extras.length > 0 && (
        <details className="inspector-section" data-testid="inspector-extra-fields">
          <summary>Extra fields (preserved) · {view.extras.length}</summary>
          <div className="extra-fields">
            {view.extras.map(({ key, value }) => (
              <div className="extra-field" key={key}>
                <code className="extra-field-key">{key}</code>
                <pre className="extra-field-value">{prettyValue(value)}</pre>
              </div>
            ))}
          </div>
        </details>
      )}
    </form>
  );
}

export function Inspector() {
  const store = useAppStoreApi();
  const inspectorOpen = useAppStore((s) => s.inspectorOpen);
  const doc = useAppStore((s) => s.history?.present ?? null);
  const paneState = useAppStore((s) => s.view.panes[s.view.activePane]);
  const focusTitleRequest = useAppStore((s) => s.focusTitleRequest);
  const repair = useAppStore((s) => s.repair);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const lastFocusRequest = useRef(0);

  const targets = useMemo(
    () => (doc ? getCommandTargets(doc, paneState) : null),
    [doc, paneState],
  );
  const selectedNode =
    doc && targets?.inspector === "single" && targets.editNodeId
      ? doc.nodes[targets.editNodeId] ?? null
      : null;
  const nodeView = useMemo(
    () => (selectedNode ? describeNodeForInspector(selectedNode) : null),
    [selectedNode],
  );

  useEffect(() => {
    if (!inspectorOpen || !selectedNode) return;
    if (focusTitleRequest === lastFocusRequest.current) return;
    lastFocusRequest.current = focusTitleRequest;
    titleInputRef.current?.focus();
    titleInputRef.current?.select?.();
  }, [focusTitleRequest, inspectorOpen, selectedNode]);

  return (
    <aside
      className={`inspector ${inspectorOpen ? "" : "collapsed"}`}
      aria-label="Inspector"
      data-testid="inspector"
      data-open={inspectorOpen ? "true" : "false"}
    >
      <div className="inspector-header">
        {inspectorOpen && <span className="inspector-title">Inspector</span>}
        <button
          type="button"
          className="icon-button"
          data-testid="inspector-toggle"
          aria-label={inspectorOpen ? "Collapse inspector" : "Expand inspector"}
          aria-expanded={inspectorOpen}
          title={inspectorOpen ? "Collapse inspector" : "Expand inspector"}
          onClick={() => store.getState().setInspectorOpen(!inspectorOpen)}
        >
          {inspectorOpen ? <PanelCollapseIcon size={15} /> : <PanelExpandIcon size={15} />}
        </button>
      </div>
      {inspectorOpen && (
        <div className="inspector-body" data-testid="inspector-body">
          {repair && !doc ? (
            <div className="inspector-hint">
              Repair mode — {repair.validation.errors.length} error
              {repair.validation.errors.length === 1 ? "" : "s"}.
            </div>
          ) : !doc || !targets || targets.inspector === "empty" ? (
            <p className="inspector-hint" data-testid="inspector-empty">
              Select a single item to edit
            </p>
          ) : targets.inspector === "multi" ? (
            <p className="inspector-multi" data-testid="inspector-multi">
              {targets.selectedCount} items selected
            </p>
          ) : selectedNode && nodeView ? (
            <SingleNodeInspector
              node={selectedNode}
              view={nodeView}
              titleInputRef={titleInputRef}
            />
          ) : (
            <p className="inspector-hint">Select a single item to edit</p>
          )}
        </div>
      )}
    </aside>
  );
}
