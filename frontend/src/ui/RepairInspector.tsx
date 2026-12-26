import { useMemo } from "react";
import type { RepairState } from "../model/store";
import {
  collectRawTagVocabulary,
  describeRawOccurrenceForInspector,
} from "../schema/places/adapter";
import { useAppStoreApi } from "./AppStoreContext";
import { EditableTextField, TagsField } from "./InspectorFields";

function prettyValue(value: unknown): string {
  try {
    const json = JSON.stringify(value, null, 2);
    return json === undefined ? String(value) : json;
  } catch {
    return String(value);
  }
}

export function RepairInspector({ repair }: { repair: RepairState }) {
  const store = useAppStoreApi();
  const view = useMemo(
    () =>
      repair.selectedOccId
        ? describeRawOccurrenceForInspector(repair.raw, repair.selectedOccId)
        : null,
    [repair.raw, repair.selectedOccId],
  );
  const tagVocabulary = useMemo(
    () => collectRawTagVocabulary(repair.raw),
    [repair.raw],
  );

  if (!repair.selectedOccId || !view) {
    return (
      <p className="inspector-hint" data-testid="repair-inspector-empty">
        Select an occurrence to inspect and repair.
      </p>
    );
  }

  const options = {
    isBuiltinRoot: view.isBuiltinRoot,
    isReadOnly: view.isReadOnly,
    isOpaque: view.kind === "opaque",
  } as const;
  const offers = repair.validation.repairOffers.filter(
    (offer) => offer.occId === view.occId,
  );
  const hasTagsError = repair.validation.errors.some(
    (issue) => issue.occId === view.occId && issue.field === "tags",
  );

  return (
    <div className="property-form repair-inspector" data-testid="repair-inspector">
      <div className="inspector-kind-row">
        <span className={`kind-badge kind-${view.kind}`}>{view.kindLabel}</span>
      </div>
      <div className="field-note mono" data-testid="repair-occurrence-path">
        {view.path || "/"} · {view.occId}
      </div>

      <EditableTextField
        identityKey={`${view.occId}:title`}
        kind={view.kind}
        options={options}
        field="title"
        value={view.titleValue}
        editable={view.titleEditable}
        label={view.titleLabel}
        testId="repair-title"
        ariaLabel="Title"
        note={view.titleNote}
        onCommit={(value) => store.getState().editRawField(view.occId, "title", value)}
      />

      {view.uri && (
        <EditableTextField
          identityKey={`${view.occId}:uri`}
          kind={view.kind}
          options={options}
          field="uri"
          value={view.uri.value}
          editable={view.uri.editable}
          label="URI"
          testId="repair-uri"
          ariaLabel="URI"
          mono
          note={view.uri.note}
          onCommit={(value) => store.getState().editRawField(view.occId, "uri", value)}
        />
      )}

      {view.tags &&
        (view.tags.editable ? (
          <TagsField
            identityKey={`${view.occId}:tags`}
            kind={view.kind}
            options={options}
            field="tags"
            value={view.tags.value}
            label="Tags"
            testId="repair-tags"
            vocabulary={tagVocabulary}
            commitWhenUnchanged={hasTagsError}
            onCommit={(value) => store.getState().editRawField(view.occId, "tags", value)}
          />
        ) : (
          <label className="field">
            <span className="field-label">Tags</span>
            <input
              className="field-input"
              data-testid="repair-tags"
              aria-label="Tags"
              type="text"
              readOnly
              value={view.tags.value}
            />
          </label>
        ))}

      <dl className="managed-fields">
        <dt>Type</dt>
        <dd>{view.kindLabel}</dd>
        <dt>Added</dt>
        <dd>
          <time title={view.added.raw}>{view.added.local}</time>
        </dd>
        <dt>Modified</dt>
        <dd>
          <time title={view.modified.raw}>{view.modified.local}</time>
        </dd>
        {view.showRoot && (
          <>
            <dt>Root</dt>
            <dd>Built-in root: {view.rootLabel}</dd>
          </>
        )}
        {view.childrenIssue && (
          <>
            <dt>Children</dt>
            <dd className="field-error">{view.childrenIssue}</dd>
          </>
        )}
      </dl>

      <details className="inspector-section" open>
        <summary>Advanced</summary>
        <dl className="managed-fields mono">
          <dt>guid</dt>
          <dd className="selectable">{view.advanced.guid || "(missing)"}</dd>
          <dt>id</dt>
          <dd className="selectable">{view.advanced.id || "(missing)"}</dd>
          <dt>index</dt>
          <dd className="selectable">{view.advanced.index || "(missing)"}</dd>
        </dl>
      </details>

      {view.extras.length > 0 && (
        <details className="inspector-section">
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

      <section className="repair-actions" data-testid="repair-actions">
        <h3 className="repair-actions-title">Repair actions</h3>
        {offers.length === 0 ? (
          <p className="inspector-hint" data-testid="repair-no-offers">
            {view.isReadOnly
              ? "This occurrence is read-only; no explicit repair actions apply here."
              : "No explicit repair actions are offered for this occurrence."}
          </p>
        ) : (
          <div className="repair-offer-list">
            {offers.map((offer) => (
              <div
                className="repair-offer"
                key={offer.id}
                data-testid={`repair-offer-${offer.kind}`}
                data-offer-id={offer.id}
              >
                <div className="repair-offer-label">{offer.label}</div>
                <div className="repair-offer-description">{offer.description}</div>
                <div className="repair-offer-summary">
                  Changes: {offer.changeSummary}
                </div>
                <button
                  type="button"
                  className="dialog-button primary repair-apply-button"
                  data-testid={`repair-apply-${offer.id}`}
                  aria-label={`Apply repair: ${offer.label}`}
                  onClick={() => store.getState().applyRepairOffer(offer.id)}
                >
                  Apply
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
