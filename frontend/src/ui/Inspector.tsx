import { useEffect, useMemo, useRef } from "react";
import type { DocNode } from "../model/types";
import { getCommandTargets } from "../model/selection";
import { getDisplayName, getFieldDescriptors } from "../schema/places/adapter";
import { KNOWN_FIELD_SET } from "../schema/places/fields";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";
import { PanelCollapseIcon, PanelExpandIcon } from "./icons";

function formatMicros(value: unknown): { local: string; raw: string } {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { local: String(value ?? "—"), raw: String(value ?? "missing") };
  }
  const date = new Date(value / 1000);
  const local = Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
  return { local, raw: `${value} µs` };
}

function prettyValue(value: unknown): string {
  try {
    const json = JSON.stringify(value, null, 2);
    return json === undefined ? String(value) : json;
  } catch {
    return String(value);
  }
}

function kindLabel(node: DocNode): string {
  if (node.kind === "bookmark") return "Bookmark";
  if (node.kind === "folder") return "Folder";
  if (node.kind === "separator") return "Separator";
  return "Unknown (read-only)";
}

function SingleNodeInspector({
  node,
  titleInputRef,
}: {
  node: DocNode;
  titleInputRef: React.RefObject<HTMLInputElement>;
}) {
  const raw = node.raw;
  const builtinLabel = raw.root ? getDisplayName(node) : null;
  const displayName = getDisplayName(node);
  const descriptors = useMemo(() => getFieldDescriptors(node.kind, raw), [node.kind, raw]);
  const titleDescriptor = descriptors.find((d) => d.key === "title");
  const uriDescriptor = descriptors.find((d) => d.key === "uri");
  const tagsDescriptor = descriptors.find((d) => d.key === "tags");

  const titleValue =
    builtinLabel !== null ? displayName : typeof raw.title === "string" ? raw.title : "";
  const uriValue = typeof raw.uri === "string" ? raw.uri : "";
  const tagsValue = typeof raw.tags === "string" ? raw.tags : "";
  const added = formatMicros(raw.dateAdded);
  const modified = formatMicros(raw.lastModified);

  const extras = useMemo(() => {
    const result: Array<{ key: string; value: unknown }> = [];
    if (node.kind === "bookmark" && Object.prototype.hasOwnProperty.call(raw, "iconUri")) {
      result.push({ key: "iconUri", value: raw.iconUri });
    }
    for (const key of Object.keys(raw)) {
      if (!KNOWN_FIELD_SET.has(key)) result.push({ key, value: raw[key] });
    }
    return result;
  }, [node.kind, raw]);

  return (
    <form className="property-form" onSubmit={(event) => event.preventDefault()}>
      <div className="inspector-kind-row">
        <span className={`kind-badge kind-${node.kind}`}>{kindLabel(node)}</span>
      </div>

      <label className="field">
        <span className="field-label">{titleDescriptor?.label ?? "Title"}</span>
        <input
          ref={titleInputRef}
          className="field-input"
          data-testid="inspector-title"
          aria-label="Title"
          type="text"
          readOnly
          aria-readonly="true"
          value={titleValue}
          placeholder={node.kind === "separator" ? "Separator title is empty" : undefined}
        />
        {titleDescriptor?.note && <span className="field-note">{titleDescriptor.note}</span>}
        {node.kind === "separator" && (
          <span className="field-note">Separator titles are read-only and must be empty.</span>
        )}
      </label>

      {node.kind === "bookmark" && (
        <>
          <label className="field">
            <span className="field-label">{uriDescriptor?.label ?? "URI"}</span>
            <input
              className="field-input mono"
              data-testid="inspector-uri"
              aria-label="URI"
              type="text"
              readOnly
              aria-readonly="true"
              value={uriValue}
            />
            {uriDescriptor?.note && <span className="field-note">{uriDescriptor.note}</span>}
          </label>
          <label className="field">
            <span className="field-label">{tagsDescriptor?.label ?? "Tags"}</span>
            <input
              className="field-input"
              data-testid="inspector-tags"
              aria-label="Tags"
              type="text"
              readOnly
              aria-readonly="true"
              value={tagsValue}
              placeholder="No tags"
            />
          </label>
        </>
      )}

      <dl className="managed-fields">
        <dt>Type</dt>
        <dd data-testid="inspector-type">{kindLabel(node)}</dd>
        <dt>Added</dt>
        <dd>
          <time title={added.raw} data-testid="inspector-date-added">
            {added.local}
          </time>
        </dd>
        <dt>Modified</dt>
        <dd>
          <time title={modified.raw} data-testid="inspector-last-modified">
            {modified.local}
          </time>
        </dd>
        {builtinLabel !== null && (
          <>
            <dt>Root</dt>
            <dd>Built-in root: {builtinLabel}</dd>
          </>
        )}
        {node.kind === "folder" && node.children.length === 0 && (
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
          <dd className="selectable">{String(raw.guid ?? "")}</dd>
          <dt>id</dt>
          <dd className="selectable">{String(raw.id ?? "")}</dd>
          <dt>index</dt>
          <dd className="selectable">{String(raw.index ?? "")}</dd>
        </dl>
      </details>

      {extras.length > 0 && (
        <details className="inspector-section" data-testid="inspector-extra-fields">
          <summary>Extra fields (preserved) · {extras.length}</summary>
          <div className="extra-fields">
            {extras.map(({ key, value }) => (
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
          ) : selectedNode ? (
            <SingleNodeInspector node={selectedNode} titleInputRef={titleInputRef} />
          ) : (
            <p className="inspector-hint">Select a single item to edit</p>
          )}
        </div>
      )}
    </aside>
  );
}
