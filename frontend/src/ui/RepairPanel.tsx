import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { OccId, RawDocument } from "../schema/places/adapter";
import type { ValidationReport } from "../model/types";
import {
  describeRawOccurrenceForInspector,
  getRawOccurrenceOrder,
  getRawOccurrenceRootId,
} from "../schema/places/adapter";
import { useAppStore, useAppStoreApi } from "./AppStoreContext";
import {
  BookmarkIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FolderIcon,
  OpaqueIcon,
  SeparatorIcon,
} from "./icons";

function KindIcon({ kind }: { kind: "bookmark" | "folder" | "separator" | "opaque" }) {
  if (kind === "folder") return <FolderIcon size={14} />;
  if (kind === "bookmark") return <BookmarkIcon size={14} />;
  if (kind === "separator") return <SeparatorIcon size={14} />;
  return <OpaqueIcon size={14} />;
}

function ancestorsOf(raw: RawDocument, occId: OccId): OccId[] {
  const chain: OccId[] = [];
  let current: OccId | null = occId;
  const seen = new Set<OccId>();
  while (current && !seen.has(current)) {
    seen.add(current);
    chain.push(current);
    const view = describeRawOccurrenceForInspector(raw, current);
    current = view?.parentOccId ?? null;
  }
  return chain;
}

function computeInitialExpanded(raw: RawDocument, validation: ValidationReport): Set<OccId> {
  const expanded = new Set<OccId>();
  const order = getRawOccurrenceOrder(raw);
  const rootId = getRawOccurrenceRootId(raw);
  expanded.add(rootId);
  if (order.length <= 80) {
    for (const occId of order) {
      const view = describeRawOccurrenceForInspector(raw, occId);
      if (view && view.childSlots.length > 0) expanded.add(occId);
    }
    return expanded;
  }
  for (const issue of validation.errors) {
    if (!issue.occId) continue;
    for (const id of ancestorsOf(raw, issue.occId)) expanded.add(id);
  }
  return expanded;
}

function OccurrenceRow({
  raw,
  occId,
  expanded,
  selectedOccId,
  errorCounts,
  warningCounts,
  onSelect,
  onToggle,
}: {
  raw: RawDocument;
  occId: OccId;
  expanded: ReadonlySet<OccId>;
  selectedOccId: OccId | null;
  errorCounts: ReadonlyMap<OccId, number>;
  warningCounts: ReadonlyMap<OccId, number>;
  onSelect: (occId: OccId) => void;
  onToggle: (occId: OccId) => void;
}) {
  const view = describeRawOccurrenceForInspector(raw, occId);
  if (!view) return null;
  const hasChildren = view.childSlots.length > 0;
  const isExpanded = expanded.has(occId);
  const selected = selectedOccId === occId;
  const errorCount = errorCounts.get(occId) ?? 0;
  const warningCount = warningCounts.get(occId) ?? 0;

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(occId);
      return;
    }
    if (event.key === "ArrowRight" && hasChildren && !isExpanded) {
      event.preventDefault();
      onToggle(occId);
      return;
    }
    if (event.key === "ArrowLeft" && hasChildren && isExpanded) {
      event.preventDefault();
      onToggle(occId);
    }
  };

  return (
    <>
      <div
        id={`repair-row-${occId}`}
        role="treeitem"
        aria-level={view.depth + 1}
        aria-selected={selected}
        aria-expanded={hasChildren ? isExpanded : undefined}
        className={`repair-row ${selected ? "selected" : ""}`}
        data-testid={`repair-occurrence-${occId}`}
        data-occ-id={occId}
        data-kind={view.kind}
        data-selected={selected ? "true" : undefined}
        style={{ paddingLeft: `${4 + view.depth * 16}px` }}
        tabIndex={0}
        onClick={() => onSelect(occId)}
        onKeyDown={handleKeyDown}
      >
        {hasChildren ? (
          <button
            type="button"
            className="tree-chevron"
            tabIndex={-1}
            aria-label={`${isExpanded ? "Collapse" : "Expand"} ${view.label || occId}`}
            aria-expanded={isExpanded}
            onClick={(event) => {
              event.stopPropagation();
              onToggle(occId);
            }}
          >
            {isExpanded ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
          </button>
        ) : (
          <span className="tree-chevron-spacer" aria-hidden="true" />
        )}
        <span className="tree-kind-icon" aria-hidden="true">
          <KindIcon kind={view.kind} />
        </span>
        <span className="tree-title" title={`${view.label} (${view.path || "/"})`}>
          {view.label}
        </span>
        <span className="repair-row-path mono">{view.path || "/"}</span>
        {errorCount > 0 && (
          <span
            className="repair-badge error"
            data-testid={`repair-error-count-${occId}`}
          >
            {errorCount} error{errorCount === 1 ? "" : "s"}
          </span>
        )}
        {warningCount > 0 && (
          <span className="repair-badge warning">
            {warningCount} warning{warningCount === 1 ? "" : "s"}
          </span>
        )}
      </div>
      {hasChildren &&
        isExpanded &&
        view.childSlots.map((slot) =>
          slot.occId ? (
            <OccurrenceRow
              key={slot.occId}
              raw={raw}
              occId={slot.occId}
              expanded={expanded}
              selectedOccId={selectedOccId}
              errorCounts={errorCounts}
              warningCounts={warningCounts}
              onSelect={onSelect}
              onToggle={onToggle}
            />
          ) : (
            <div
              key={`slot-${slot.slot}`}
              className="repair-row repair-slot-row"
              data-testid={`repair-slot-${occId}-${slot.slot}`}
              style={{ paddingLeft: `${4 + (view.depth + 1) * 16}px` }}
            >
              <span className="tree-chevron-spacer" aria-hidden="true" />
              <span className="tree-kind-icon" aria-hidden="true">
                <OpaqueIcon size={14} />
              </span>
              <span className="tree-title">
                Malformed child entry at index {slot.slot}
                {slot.issue ? ` — ${slot.issue}` : ""}
              </span>
              <span className="repair-badge error">error</span>
            </div>
          ),
        )}
    </>
  );
}

export function RepairPanel() {
  const store = useAppStoreApi();
  const repair = useAppStore((s) => s.repair);
  const [expanded, setExpanded] = useState<Set<OccId>>(() =>
    repair ? computeInitialExpanded(repair.raw, repair.validation) : new Set(),
  );

  const docKey = repair
    ? `${repair.filePath ?? ""}|${repair.fingerprint.sha256}|${repair.raw.rootOccId}`
    : "";

  useEffect(() => {
    if (!repair) return;
    setExpanded(computeInitialExpanded(repair.raw, repair.validation));
    // Reset expansion only when the loaded repair document changes, not after
    // each repair action within the same document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docKey]);

  const counts = useMemo(() => {
    const errors = new Map<OccId, number>();
    const warnings = new Map<OccId, number>();
    if (!repair) return { errors, warnings };
    for (const issue of repair.validation.errors) {
      if (issue.occId) errors.set(issue.occId, (errors.get(issue.occId) ?? 0) + 1);
    }
    for (const issue of repair.validation.warnings) {
      if (issue.occId) warnings.set(issue.occId, (warnings.get(issue.occId) ?? 0) + 1);
    }
    return { errors, warnings };
  }, [repair]);

  if (!repair) return null;

  const rootId = getRawOccurrenceRootId(repair.raw);
  const selectedOccId = repair.selectedOccId;
  const errorCount = repair.validation.errors.length;
  const warningCount = repair.validation.warnings.length;
  const globalOffers = repair.validation.repairOffers.filter((offer) => !offer.occId);

  const revealOccurrence = (occId: OccId) => {
    const ancestors = ancestorsOf(repair.raw, occId);
    setExpanded((previous) => {
      const next = new Set(previous);
      for (const id of ancestors) next.add(id);
      return next;
    });
    store.getState().selectRepairOccurrence(occId);
    window.setTimeout(() => {
      document
        .getElementById(`repair-row-${occId}`)
        ?.scrollIntoView?.({ block: "nearest" });
    }, 0);
  };

  const toggleExpanded = (occId: OccId) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(occId)) next.delete(occId);
      else next.add(occId);
      return next;
    });
  };

  return (
    <div className="repair-panel" data-testid="repair-panel">
      <header className="repair-header">
        <h2 data-testid="repair-heading">
          Repair mode — {errorCount} error{errorCount === 1 ? "" : "s"}
          {warningCount > 0
            ? ` · ${warningCount} warning${warningCount === 1 ? "" : "s"}`
            : ""}
        </h2>
        <p className="repair-note">
          Structural editing, clipboard/sort actions and saving are disabled until all
          errors are fixed. Raw occurrences stay individually addressable; targeted field
          edits and explicit repairs are undoable.
        </p>
      </header>
      <div className="repair-columns">
        <section className="repair-tree-section" aria-label="Raw occurrences">
          <h3 className="repair-section-title">Raw occurrences</h3>
          <div className="repair-tree" role="tree" aria-label="Raw occurrences">
            {rootId && (
              <OccurrenceRow
                raw={repair.raw}
                occId={rootId}
                expanded={expanded}
                selectedOccId={selectedOccId}
                errorCounts={counts.errors}
                warningCounts={counts.warnings}
                onSelect={(occId) => store.getState().selectRepairOccurrence(occId)}
                onToggle={toggleExpanded}
              />
            )}
          </div>
        </section>
        <section
          className="repair-issues-section"
          aria-label="Validation issues"
          data-testid="repair-issues"
        >
          <h3 className="repair-section-title">
            Validation issues · {errorCount} error{errorCount === 1 ? "" : "s"} ·{" "}
            {warningCount} warning{warningCount === 1 ? "" : "s"}
          </h3>
          <div className="repair-issue-list">
            {[...repair.validation.errors, ...repair.validation.warnings].map((issue) => (
              <div
                key={issue.id}
                className={`validation-issue ${issue.severity}`}
                data-testid={`repair-issue-${issue.id}`}
              >
                <div className="validation-issue-head">
                  <span className="validation-severity">{issue.severity}</span>
                  <code>{issue.code}</code>
                  {issue.occId && (
                    <button
                      type="button"
                      className="repair-inspect-button"
                      data-testid={`repair-inspect-${issue.id}`}
                      data-occ-id={issue.occId}
                      aria-label={`Inspect occurrence ${issue.occId}`}
                      onClick={() => revealOccurrence(issue.occId!)}
                    >
                      Inspect
                    </button>
                  )}
                </div>
                <div className="validation-issue-message">{issue.message}</div>
                <div className="validation-issue-path mono">
                  {issue.path || "/"}
                  {issue.occId ? ` · ${issue.occId}` : ""}
                </div>
              </div>
            ))}
          </div>
          {globalOffers.length > 0 && (
            <div className="repair-global-offers" data-testid="repair-global-offers">
              <h4 className="repair-actions-title">Other repair actions</h4>
              <div className="repair-offer-list">
                {globalOffers.map((offer) => (
                  <div
                    className="repair-offer"
                    key={offer.id}
                    data-testid={`repair-offer-${offer.kind}`}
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
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
