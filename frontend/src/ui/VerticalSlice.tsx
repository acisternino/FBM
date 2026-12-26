import { useCallback, useEffect, useMemo, useState } from "react";
import type { FileProvider, OpenedFile, SavedFile } from "../platform/fileProvider";
import { formatPlacesJson, parsePlacesPreview, type ParsedPlacesPreview } from "../schema/places/preview";
import { DndSpike } from "../dnd/DndSpike";
import "./VerticalSlice.css";

interface VerticalSliceProps {
  provider: FileProvider;
}

export function VerticalSlice({ provider }: VerticalSliceProps) {
  const [opened, setOpened] = useState<OpenedFile | null>(null);
  const [saved, setSaved] = useState<SavedFile | null>(null);
  const [status, setStatus] = useState("Ready");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showSpike, setShowSpike] = useState(false);

  const parsed = useMemo<{ preview?: ParsedPlacesPreview; parseError?: string }>(() => {
    if (!opened) return {};
    try {
      return { preview: parsePlacesPreview(opened.content) };
    } catch (err) {
      return { parseError: err instanceof Error ? err.message : String(err) };
    }
  }, [opened]);

  const adoptOpened = useCallback((file: OpenedFile) => {
    setOpened(file);
    setSaved(null);
    setError(null);
    setStatus(`Opened ${file.path}`);
  }, []);

  useEffect(() => {
    let cancelled = false;
    provider
      .openStartup()
      .then((file) => {
        if (cancelled || !file) return;
        adoptOpened(file);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setStatus("Failed to open startup file");
      });
    return () => {
      cancelled = true;
    };
  }, [provider, adoptOpened]);

  const handleOpen = async () => {
    setBusy(true);
    setError(null);
    try {
      const file = await provider.openFile();
      if (!file) {
        setStatus("Open cancelled");
        return;
      }
      adoptOpened(file);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      setStatus("Open failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCopy = async () => {
    if (!parsed.preview) return;
    setBusy(true);
    setError(null);
    try {
      const formatted = formatPlacesJson(parsed.preview.document);
      const result = await provider.saveCopy(formatted);
      if (!result) {
        setStatus("Save cancelled");
        return;
      }
      setSaved(result);
      setStatus(`Saved 2-space indented copy to ${result.path}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      setStatus("Save failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="slice-root">
        <header className="slice-header">
          <div>
            <h1>fbm</h1>
            <span className="slice-tag">Milestone 1 vertical slice — provisional preview</span>
          </div>
          <div className="slice-actions">
            <button
              type="button"
              className="slice-button primary"
              data-testid="open-button"
              onClick={handleOpen}
              disabled={busy}
            >
              Open…
            </button>
            <button
              type="button"
              className="slice-button"
              data-testid="save-copy-button"
              onClick={handleSaveCopy}
              disabled={busy || !parsed.preview}
            >
              Save copy…
            </button>
            <button
              type="button"
              className="slice-button"
              data-testid="toggle-spike-button"
              aria-expanded={showSpike}
              onClick={() => setShowSpike((v) => !v)}
            >
              {showSpike ? "Hide DnD spike" : "DnD spike"}
            </button>
          </div>
        </header>

        {error && (
          <div className="slice-error" role="alert" data-testid="error">
            {error}
          </div>
        )}

        <section className="slice-card" aria-label="Document summary">
          <h2>Loaded document</h2>
          {!opened ? (
            <p className="slice-status" data-testid="empty-hint">
              No document loaded. Use Open… to choose a Firefox Places bookmarks backup.
            </p>
          ) : parsed.parseError ? (
            <div className="slice-error" role="alert" data-testid="parse-error">
              Could not parse document: {parsed.parseError}
            </div>
          ) : (
            <>
              <div className="slice-stat">
                <span className="slice-stat-value" data-testid="node-count">
                  {parsed.preview?.nodeCount.toLocaleString("en-US")}
                </span>
                <span className="slice-stat-label">raw node objects in the Places JSON tree</span>
              </div>
              <dl className="slice-meta">
                <dt>File</dt>
                <dd data-testid="file-path">{opened.path}</dd>
                <dt>Size</dt>
                <dd data-testid="file-size">{opened.fingerprint.size.toLocaleString("en-US")} bytes</dd>
                <dt>Modified</dt>
                <dd className="mono" data-testid="file-mtime">
                  {opened.fingerprint.mtime}
                </dd>
                <dt>SHA-256</dt>
                <dd className="mono" data-testid="file-sha256">
                  {opened.fingerprint.sha256}
                </dd>
                {saved && (
                  <>
                    <dt>Saved copy</dt>
                    <dd className="slice-ok" data-testid="saved-path">
                      {saved.path} ({saved.fingerprint.size.toLocaleString("en-US")} bytes)
                    </dd>
                  </>
                )}
              </dl>
            </>
          )}
        </section>

        <div className="slice-status" role="status" data-testid="status">
          {status}
        </div>

        {showSpike && (
          <section className="slice-card" aria-label="Pointer drag-and-drop risk spike">
            <DndSpike />
          </section>
        )}
      </div>
    </>
  );
}
