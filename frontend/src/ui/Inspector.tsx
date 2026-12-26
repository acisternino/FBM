import { useEffect, useMemo, useRef } from "react";
import type { DocNode } from "../model/types";
import type { EditableField } from "../model/store";
import { getCommandTargets } from "../model/selection";
import { isLockedForMutation } from "../model/guards";
import {
  collectDocumentTagVocabulary,
  describeNodeForInspector,
  type InspectorNodeView,
} from "../schema/places/adapter";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";
import { EditableTextField, TagsField } from "./InspectorFields";
import { RepairInspector } from "./RepairInspector";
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
  uriInputRef,
  tagsInputRef,
  tagVocabulary,
}: {
  node: DocNode;
  view: InspectorNodeView;
  titleInputRef: React.RefObject<HTMLInputElement>;
  uriInputRef: React.RefObject<HTMLInputElement>;
  tagsInputRef: React.RefObject<HTMLInputElement>;
  tagVocabulary: string[];
}) {
  const store = useAppStoreApi();
  const options = {
    isBuiltinRoot: view.isBuiltinRoot,
    isReadOnly: view.isReadOnly,
    isOpaque: node.kind === "opaque",
  } as const;

  const pendingErrorHandler = (field: EditableField) => (message: string | null) => {
    const current = store.getState().pendingEditorError;
    if (message) {
      store.getState().setPendingEditorError({ nodeId: node.id, field, error: message });
    } else if (current && current.nodeId === node.id && current.field === field) {
      store.getState().setPendingEditorError(null);
    }
  };

  const pendingDraftHandler = (field: EditableField) => (dirty: boolean) => {
    const current = store.getState().pendingEditorDraft;
    if (dirty) {
      store.getState().setPendingEditorDraft({ nodeId: node.id, field });
    } else if (current && current.nodeId === node.id && current.field === field) {
      store.getState().setPendingEditorDraft(null);
    }
  };

  return (
    <form className="property-form" onSubmit={(event) => event.preventDefault()}>
      <div className="inspector-kind-row">
        <span className={`kind-badge kind-${node.kind}`}>{view.kindLabel}</span>
      </div>

      <EditableTextField
        identityKey={`${node.id}:title`}
        kind={node.kind}
        options={options}
        field="title"
        value={view.titleValue}
        editable={view.titleEditable}
        label={view.titleLabel}
        testId="inspector-title"
        ariaLabel="Title"
        placeholder={node.kind === "separator" ? "Separator title is empty" : undefined}
        note={view.titleNote}
        inputRef={titleInputRef}
        onCommit={(value) => store.getState().editNodeField(node.id, "title", value)}
        onPendingError={pendingErrorHandler("title")}
        onPendingDraft={pendingDraftHandler("title")}
      />

      {view.uri && (
        <EditableTextField
          identityKey={`${node.id}:uri`}
          kind={node.kind}
          options={options}
          field="uri"
          value={view.uri.value}
          editable={view.uri.editable}
          label="URI"
          testId="inspector-uri"
          ariaLabel="URI"
          mono
          note={view.uri.note}
          inputRef={uriInputRef}
          onCommit={(value) => store.getState().editNodeField(node.id, "uri", value)}
          onPendingError={pendingErrorHandler("uri")}
          onPendingDraft={pendingDraftHandler("uri")}
        />
      )}

      {view.tags &&
        (view.tags.editable ? (
          <TagsField
            identityKey={`${node.id}:tags`}
            kind={node.kind}
            options={options}
            field="tags"
            value={view.tags.value}
            label="Tags"
            testId="inspector-tags"
            vocabulary={tagVocabulary}
            inputRef={tagsInputRef}
            onCommit={(value) => store.getState().editNodeField(node.id, "tags", value)}
            onPendingError={pendingErrorHandler("tags")}
            onPendingDraft={pendingDraftHandler("tags")}
          />
        ) : (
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
        ))}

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

export function Inspector({ width }: { width: number }) {
  const store = useAppStoreApi();
  const inspectorOpen = useAppStore((s) => s.inspectorOpen);
  const doc = useAppStore((s) => s.history?.present ?? null);
  const paneState = useAppStore((s) => s.view.panes[s.view.activePane]);
  const focusTitleRequest = useAppStore((s) => s.focusTitleRequest);
  const focusFieldRequest = useAppStore((s) => s.focusFieldRequest);
  const repair = useAppStore((s) => s.repair);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const uriInputRef = useRef<HTMLInputElement | null>(null);
  const tagsInputRef = useRef<HTMLInputElement | null>(null);
  const lastFocusRequest = useRef(0);
  const lastFocusFieldNonce = useRef(0);

  const targets = useMemo(
    () => (doc ? getCommandTargets(doc, paneState) : null),
    [doc, paneState],
  );
  const selectedNode =
    doc && targets?.inspector === "single" && targets.editNodeId
      ? doc.nodes[targets.editNodeId] ?? null
      : null;
  const nodeView = useMemo(
    () =>
      selectedNode && doc
        ? describeNodeForInspector(selectedNode, {
            isReadOnly: isLockedForMutation(doc, selectedNode.id),
          })
        : null,
    [selectedNode, doc],
  );
  const tagVocabulary = useMemo(
    () => (doc ? collectDocumentTagVocabulary(doc) : []),
    [doc],
  );

  useEffect(() => {
    if (!inspectorOpen || !selectedNode) return;
    if (focusTitleRequest === lastFocusRequest.current) return;
    lastFocusRequest.current = focusTitleRequest;
    titleInputRef.current?.focus();
    titleInputRef.current?.select?.();
  }, [focusTitleRequest, inspectorOpen, selectedNode]);

  useEffect(() => {
    if (!inspectorOpen || !selectedNode || !focusFieldRequest) return;
    if (focusFieldRequest.nonce === lastFocusFieldNonce.current) return;
    if (focusFieldRequest.nodeId !== selectedNode.id) return;
    lastFocusFieldNonce.current = focusFieldRequest.nonce;
    const ref =
      focusFieldRequest.field === "title"
        ? titleInputRef
        : focusFieldRequest.field === "uri"
          ? uriInputRef
          : tagsInputRef;
    ref.current?.focus();
    ref.current?.select?.();
  }, [focusFieldRequest, inspectorOpen, selectedNode]);

  const selectedNodeId = selectedNode?.id ?? null;
  useEffect(() => {
    return () => {
      if (!selectedNodeId) return;
      const pending = store.getState().pendingEditorError;
      if (pending && pending.nodeId === selectedNodeId) {
        store.getState().setPendingEditorError(null);
      }
      const draft = store.getState().pendingEditorDraft;
      if (draft && draft.nodeId === selectedNodeId) {
        store.getState().setPendingEditorDraft(null);
      }
    };
  }, [selectedNodeId, store]);

  return (
    <aside
      id="inspector-panel"
      className={`inspector ${inspectorOpen ? "" : "collapsed"}`}
      aria-label="Inspector"
      data-testid="inspector"
      data-open={inspectorOpen ? "true" : "false"}
      style={
        inspectorOpen ? { flexBasis: `${width}px`, width: `${width}px` } : undefined
      }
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
            <RepairInspector repair={repair} />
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
              uriInputRef={uriInputRef}
              tagsInputRef={tagsInputRef}
              tagVocabulary={tagVocabulary}
            />
          ) : (
            <p className="inspector-hint">Select a single item to edit</p>
          )}
        </div>
      )}
    </aside>
  );
}
