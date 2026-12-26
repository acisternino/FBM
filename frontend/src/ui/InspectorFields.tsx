import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import type { Kind } from "../model/types";
import type { EditFieldResult } from "../model/store";
import {
  canonicalizeTagList,
  isPlaceUri,
  parseTagCsv,
  validateFieldEdit,
} from "../schema/places/adapter";

export interface FieldValidationOptions {
  isBuiltinRoot?: boolean;
  isReadOnly?: boolean;
  isOpaque?: boolean;
}

interface BaseEditableFieldProps {
  identityKey: string;
  kind: Kind;
  options: FieldValidationOptions;
  field: "title" | "uri" | "tags";
  onCommit: (value: unknown) => EditFieldResult;
  onPendingError?: (error: string | null) => void;
  onPendingDraft?: (dirty: boolean) => void;
  inputRef?: RefObject<HTMLInputElement>;
}

function useFieldValidation(
  field: "title" | "uri" | "tags",
  kind: Kind,
  value: unknown,
  options: FieldValidationOptions,
) {
  return useMemo(
    () =>
      validateFieldEdit(kind, field, value, {
        isBuiltinRoot: options.isBuiltinRoot,
        isReadOnly: options.isReadOnly,
        isOpaque: options.isOpaque,
      }),
    [field, kind, value, options.isBuiltinRoot, options.isReadOnly, options.isOpaque],
  );
}

export function EditableTextField({
  identityKey,
  kind,
  options,
  field,
  value,
  editable,
  label,
  testId,
  ariaLabel,
  placeholder,
  note,
  mono,
  onCommit,
  onPendingError,
  onPendingDraft,
  inputRef,
}: BaseEditableFieldProps & {
  value: string;
  editable: boolean;
  label: string;
  testId: string;
  ariaLabel: string;
  placeholder?: string;
  note?: string;
  mono?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [commitWarning, setCommitWarning] = useState<string | null>(null);

  useEffect(() => {
    setDraft(value);
    setCommitError(null);
    setCommitWarning(null);
  }, [identityKey, value]);

  const validation = useFieldValidation(field, kind, draft, options);
  const effectiveNote =
    field === "uri" && isPlaceUri(draft) ? "Advanced Firefox query syntax" : note;
  const liveError = validation.ok ? null : validation.error ?? "Invalid value.";
  const error = editable ? commitError ?? liveError : null;
  const warning = editable ? validation.warning ?? commitWarning : null;

  useEffect(() => {
    if (!editable) return;
    onPendingError?.(error);
  }, [editable, error, onPendingError]);

  const draftDirty = editable && draft !== value;
  useEffect(() => {
    onPendingDraft?.(draftDirty);
    return () => onPendingDraft?.(false);
  }, [draftDirty, onPendingDraft]);

  const commit = (): boolean => {
    if (!editable) return false;
    const check = validateFieldEdit(kind, field, draft, {
      isBuiltinRoot: options.isBuiltinRoot,
      isReadOnly: options.isReadOnly,
      isOpaque: options.isOpaque,
    });
    if (!check.ok) {
      setCommitError(check.error ?? "Invalid value.");
      return false;
    }
    const result = onCommit(check.normalized ?? draft);
    if (!result.ok) {
      setCommitError(result.error ?? "Commit failed.");
      return false;
    }
    setCommitError(null);
    setCommitWarning(result.warning ?? null);
    return true;
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      commit();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setDraft(value);
      setCommitError(null);
      setCommitWarning(null);
      onPendingError?.(null);
    }
  };

  const input = (
    <input
      ref={inputRef}
      className={`field-input ${mono ? "mono" : ""}`}
      data-testid={testId}
      aria-label={ariaLabel}
      type="text"
      readOnly={!editable}
      aria-readonly={!editable ? "true" : undefined}
      aria-invalid={error ? "true" : undefined}
      value={editable ? draft : value}
      placeholder={placeholder}
      onChange={(event) => {
        if (!editable) return;
        setDraft(event.target.value);
        setCommitError(null);
        setCommitWarning(null);
      }}
      onBlur={() => {
        if (editable) commit();
      }}
      onKeyDown={editable ? handleKeyDown : undefined}
    />
  );

  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {input}
      {effectiveNote && <span className="field-note">{effectiveNote}</span>}
      {error && (
        <span className="field-error" role="alert" data-testid={`${testId}-error`}>
          {error}
        </span>
      )}
      {!error && warning && (
        <span className="field-warning" role="status" data-testid={`${testId}-warning`}>
          {warning}
        </span>
      )}
    </label>
  );
}

function sameTokens(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function TagsField({
  identityKey,
  kind,
  options,
  value,
  label,
  testId,
  vocabulary,
  commitWhenUnchanged,
  onCommit,
  onPendingError,
  onPendingDraft,
  inputRef,
}: BaseEditableFieldProps & {
  value: string;
  label: string;
  testId: string;
  vocabulary: string[];
  commitWhenUnchanged?: boolean;
}) {
  const [tokens, setTokens] = useState<string[]>(() => parseTagCsv(value).tags);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [commitWarning, setCommitWarning] = useState<string | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTokens(parseTagCsv(value).tags);
    setInput("");
    setError(null);
    setCommitWarning(null);
  }, [identityKey, value]);

  const validation = useFieldValidation("tags", kind, tokens, options);
  const liveError = validation.ok ? null : validation.error ?? "Invalid tags.";
  const displayError = error ?? liveError;

  useEffect(() => {
    onPendingError?.(displayError);
  }, [displayError, onPendingError]);

  const draftDirty = !sameTokens(tokens, parseTagCsv(value).tags) || input.length > 0;
  useEffect(() => {
    onPendingDraft?.(draftDirty);
    return () => onPendingDraft?.(false);
  }, [draftDirty, onPendingDraft]);

  const suggestions = useMemo(() => {
    const query = input.trim().toLowerCase();
    return vocabulary
      .filter((tag) => !tokens.includes(tag))
      .filter((tag) => query.length === 0 || tag.toLowerCase().includes(query))
      .slice(0, 20);
  }, [input, tokens, vocabulary]);

  const committedTokens = useMemo(() => parseTagCsv(value).tags, [value]);

  const addInputToken = (
    baseTokens: string[],
    rawInput: string,
  ): { ok: boolean; tokens: string[] } => {
    const candidate = rawInput.trim();
    if (candidate.length === 0) return { ok: true, tokens: baseTokens };
    if (candidate.includes(",")) {
      setError("Tags cannot contain commas.");
      return { ok: false, tokens: baseTokens };
    }
    if (baseTokens.includes(candidate)) {
      setError(`Duplicate tag ${JSON.stringify(candidate)}.`);
      return { ok: false, tokens: baseTokens };
    }
    const canonical = canonicalizeTagList([...baseTokens, candidate]);
    if (!canonical.ok) {
      setError(canonical.error ?? "Invalid tag.");
      return { ok: false, tokens: baseTokens };
    }
    setError(null);
    return { ok: true, tokens: canonical.tags };
  };

  const commitTokens = (nextTokens: string[]): boolean => {
    const check = validateFieldEdit(kind, "tags", nextTokens, {
      isBuiltinRoot: options.isBuiltinRoot,
      isReadOnly: options.isReadOnly,
      isOpaque: options.isOpaque,
    });
    if (!check.ok) {
      setError(check.error ?? "Invalid tags.");
      return false;
    }
    const result = onCommit(check.normalized);
    if (!result.ok) {
      setError(result.error ?? "Commit failed.");
      return false;
    }
    setError(null);
    setCommitWarning(result.warning ?? null);
    setTokens(check.normalized ? parseTagCsv(String(check.normalized)).tags : []);
    return true;
  };

  const commitWithPendingInput = (baseTokens: string[]): boolean => {
    let nextTokens = baseTokens;
    if (input.trim().length > 0) {
      const added = addInputToken(baseTokens, input);
      if (!added.ok) return false;
      nextTokens = added.tokens;
      if (!commitTokens(nextTokens)) return false;
      setInput("");
      return true;
    }
    if (sameTokens(nextTokens, committedTokens)) {
      if (!commitWhenUnchanged) return true;
      return commitTokens(nextTokens);
    }
    if (!commitTokens(nextTokens)) return false;
    setInput("");
    return true;
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      commitWithPendingInput(tokens);
      return;
    }
    if (event.key === ",") {
      event.preventDefault();
      event.stopPropagation();
      if (input.trim().length === 0) return;
      const added = addInputToken(tokens, input);
      if (!added.ok) return;
      setInput("");
      setTokens(added.tokens);
      return;
    }
    if (event.key === "Backspace" && input.length === 0 && tokens.length > 0) {
      event.preventDefault();
      setTokens(tokens.slice(0, -1));
      setError(null);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setTokens(parseTagCsv(value).tags);
      setInput("");
      setError(null);
      setCommitWarning(null);
      onPendingError?.(null);
    }
  };

  const handleBlur = (event: ReactFocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && event.currentTarget.contains(next)) return;
    commitWithPendingInput(tokens);
  };

  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div
        ref={editorRef}
        className="tag-editor"
        data-testid={`${testId}-editor`}
        onBlur={handleBlur}
      >
        <div className="tag-chips" data-testid={`${testId}-chips`}>
          {tokens.length === 0 ? (
            <span className="tag-empty">No tags</span>
          ) : (
            tokens.map((tag) => (
              <span
                className="tag-chip"
                key={tag}
                data-testid={`${testId}-chip-${tag}`}
              >
                <span>{tag}</span>
                <button
                  type="button"
                  className="tag-chip-remove"
                  aria-label={`Remove tag ${tag}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    const hadFocusInside =
                      editorRef.current?.contains(document.activeElement) ?? false;
                    const nextTokens = tokens.filter((item) => item !== tag);
                    setTokens(nextTokens);
                    setError(null);
                    if (!hadFocusInside && !commitTokens(nextTokens)) {
                      setTokens(tokens);
                    }
                  }}
                >
                  ×
                </button>
              </span>
            ))
          )}
        </div>
        <input
          ref={inputRef}
          className="field-input tag-input"
          data-testid={testId}
          aria-label="Add tag"
          type="text"
          value={input}
          list="inspector-tag-suggestions"
          placeholder="Add tag…"
          aria-invalid={displayError ? "true" : undefined}
          onChange={(event) => {
            setInput(event.target.value);
            setError(null);
            setCommitWarning(null);
          }}
          onKeyDown={handleKeyDown}
        />
        <datalist id="inspector-tag-suggestions" data-testid={`${testId}-suggestions`}>
          {suggestions.map((tag) => (
            <option key={tag} value={tag} />
          ))}
        </datalist>
      </div>
      {displayError && (
        <span className="field-error" role="alert" data-testid={`${testId}-error`}>
          {displayError}
        </span>
      )}
      {!displayError && commitWarning && (
        <span className="field-warning" role="status" data-testid={`${testId}-warning`}>
          {commitWarning}
        </span>
      )}
    </div>
  );
}
