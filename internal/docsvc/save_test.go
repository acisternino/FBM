package docsvc

import (
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"
)

func backupFiles(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, entry := range entries {
		if strings.Contains(entry.Name(), ".backup-") {
			names = append(names, entry.Name())
		}
	}
	sort.Strings(names)
	return names
}

func TestSaveDocumentCreatesBackupOncePerTargetAndDetectsExternalChange(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "bookmarks.json")
	original := []byte("{\"title\":\"original\"}\n")
	if err := os.WriteFile(path, original, 0o644); err != nil {
		t.Fatal(err)
	}
	svc := NewDocumentService("")
	opened, err := svc.OpenPath(path)
	if err != nil {
		t.Fatal(err)
	}

	// First same-path save creates one mandatory backup.
	first := "{\n  \"title\": \"first\"\n}\n"
	resp, err := svc.SaveDocument(SaveRequest{
		Path:                path,
		Content:             first,
		ExpectedFingerprint: &opened.Fingerprint,
	})
	if err != nil {
		t.Fatalf("first save: %v", err)
	}
	if resp.Saved == nil || resp.Conflict != nil {
		t.Fatalf("first save response = %+v", resp)
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != first {
		t.Fatalf("first write content = %q", got)
	}
	backups := backupFiles(t, dir)
	if len(backups) != 1 {
		t.Fatalf("backups after first save = %v, want 1", backups)
	}
	backupContent, err := os.ReadFile(filepath.Join(dir, backups[0]))
	if err != nil {
		t.Fatal(err)
	}
	if string(backupContent) != string(original) {
		t.Fatalf("backup content = %q, want original", backupContent)
	}

	// Second save with current fingerprint reuses the session backup flag.
	second := "{\n  \"title\": \"second\"\n}\n"
	resp2, err := svc.SaveDocument(SaveRequest{
		Path:                path,
		Content:             second,
		ExpectedFingerprint: &resp.Saved.Fingerprint,
	})
	if err != nil {
		t.Fatalf("second save: %v", err)
	}
	if resp2.Saved == nil || resp2.Conflict != nil {
		t.Fatalf("second save response = %+v", resp2)
	}
	if got := backupFiles(t, dir); len(got) != 1 {
		t.Fatalf("backups after second save = %v, want 1", got)
	}

	// External modification must conflict before writing/backing up.
	external := []byte("{\"title\":\"external\"}\n")
	if err := os.WriteFile(path, external, 0o644); err != nil {
		t.Fatal(err)
	}
	resp3, err := svc.SaveDocument(SaveRequest{
		Path:                path,
		Content:             "{\"title\":\"ours\"}\n",
		ExpectedFingerprint: &resp2.Saved.Fingerprint,
	})
	if err != nil {
		t.Fatalf("conflict save: %v", err)
	}
	if resp3.Conflict == nil || resp3.Conflict.Kind != "external-change" || resp3.Saved != nil {
		t.Fatalf("expected external-change conflict, got %+v", resp3)
	}
	if resp3.Conflict.CurrentFingerprint == nil || resp3.Conflict.CurrentFingerprint.SHA256 != FingerprintBytes(external, mustModTime(t, path)).SHA256 {
		t.Fatalf("conflict current fingerprint = %+v", resp3.Conflict.CurrentFingerprint)
	}
	got, _ = os.ReadFile(path)
	if string(got) != string(external) {
		t.Fatalf("conflict write changed target: %q", got)
	}
	if got := backupFiles(t, dir); len(got) != 1 {
		t.Fatalf("conflict must not create backup: %v", got)
	}

	// Confirmed overwrite writes and backs up the external version (flag already set).
	resp4, err := svc.SaveDocument(SaveRequest{
		Path:                path,
		Content:             "{\"title\":\"overwritten\"}\n",
		ExpectedFingerprint: &resp2.Saved.Fingerprint,
		OverwriteConfirmed:  true,
	})
	if err != nil || resp4.Saved == nil {
		t.Fatalf("confirmed overwrite = (%+v, %v)", resp4, err)
	}
	got, _ = os.ReadFile(path)
	if string(got) != "{\"title\":\"overwritten\"}\n" {
		t.Fatalf("overwritten content = %q", got)
	}
	if got := backupFiles(t, dir); len(got) != 1 {
		t.Fatalf("backup count after confirmed overwrite = %v", got)
	}
}

func TestSaveDocumentSaveAsOverwriteAndResetBackupFlag(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "existing.json")
	original := []byte("{\"title\":\"existing\"}\n")
	if err := os.WriteFile(path, original, 0o644); err != nil {
		t.Fatal(err)
	}
	svc := NewDocumentService("")

	// Existing target without expected fingerprint requires confirmation.
	resp, err := svc.SaveDocument(SaveRequest{
		Path:     path,
		Content:  "{\"title\":\"save-as\"}\n",
		IsSaveAs: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if resp.Conflict == nil || resp.Conflict.Kind != "target-exists" {
		t.Fatalf("expected target-exists conflict, got %+v", resp)
	}
	if got := backupFiles(t, dir); len(got) != 0 {
		t.Fatalf("conflict must not create backup: %v", got)
	}

	// Confirmed Save As overwrite backs up existing target, then resets flag.
	confirmed, err := svc.SaveDocument(SaveRequest{
		Path:               path,
		Content:            "{\"title\":\"save-as\"}\n",
		OverwriteConfirmed: true,
		IsSaveAs:           true,
	})
	if err != nil || confirmed.Saved == nil {
		t.Fatalf("confirmed save-as = (%+v, %v)", confirmed, err)
	}
	backups := backupFiles(t, dir)
	if len(backups) != 1 {
		t.Fatalf("save-as overwrite backups = %v, want 1", backups)
	}
	backupContent, _ := os.ReadFile(filepath.Join(dir, backups[0]))
	if string(backupContent) != string(original) {
		t.Fatalf("save-as backup content = %q", backupContent)
	}

	// Flag reset by Save As: first Save afterwards creates another backup.
	next, err := svc.SaveDocument(SaveRequest{
		Path:                path,
		Content:             "{\"title\":\"next\"}\n",
		ExpectedFingerprint: &confirmed.Saved.Fingerprint,
	})
	if err != nil || next.Saved == nil {
		t.Fatalf("next save = (%+v, %v)", next, err)
	}
	if got := backupFiles(t, dir); len(got) != 2 {
		t.Fatalf("backups after save-as then save = %v, want 2", got)
	}
	latest, _ := os.ReadFile(filepath.Join(dir, backupFiles(t, dir)[1]))
	if string(latest) != "{\"title\":\"save-as\"}\n" {
		t.Fatalf("second backup content = %q", latest)
	}
}

func TestSaveDocumentNewTargetNoBackupThenBackupOnOverwrite(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "new.json")
	svc := NewDocumentService("")
	resp, err := svc.SaveDocument(SaveRequest{
		Path:     path,
		Content:  "{\"title\":\"v1\"}\n",
		IsSaveAs: true,
	})
	if err != nil || resp.Saved == nil {
		t.Fatalf("new save = (%+v, %v)", resp, err)
	}
	if backups := backupFiles(t, dir); len(backups) != 0 {
		t.Fatalf("new file should have no backup: %v", backups)
	}
	second, err := svc.SaveDocument(SaveRequest{
		Path:                path,
		Content:             "{\"title\":\"v2\"}\n",
		ExpectedFingerprint: &resp.Saved.Fingerprint,
	})
	if err != nil || second.Saved == nil {
		t.Fatalf("overwrite new file = (%+v, %v)", second, err)
	}
	backups := backupFiles(t, dir)
	if len(backups) != 1 {
		t.Fatalf("overwrite new file backups = %v, want 1", backups)
	}
	backupContent, _ := os.ReadFile(filepath.Join(dir, backups[0]))
	if string(backupContent) != "{\"title\":\"v1\"}\n" {
		t.Fatalf("backup content = %q", backupContent)
	}
}

func TestSaveDocumentBackupFailureAbortsBeforeWriting(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "keep.json")
	original := []byte("{\"title\":\"keep\"}\n")
	if err := os.WriteFile(path, original, 0o644); err != nil {
		t.Fatal(err)
	}
	previous := writeBackupFn
	writeBackupFn = func(string, []byte, os.FileMode) (string, error) {
		return "", os.ErrPermission
	}
	t.Cleanup(func() { writeBackupFn = previous })

	svc := NewDocumentService("")
	opened, err := svc.OpenPath(path)
	if err != nil {
		t.Fatal(err)
	}
	resp, err := svc.SaveDocument(SaveRequest{
		Path:                path,
		Content:             "{\"title\":\"changed\"}\n",
		ExpectedFingerprint: &opened.Fingerprint,
	})
	if err == nil {
		t.Fatalf("expected backup error, got response %+v", resp)
	}
	if !strings.Contains(err.Error(), "backup") {
		t.Fatalf("error = %v, want backup failure context", err)
	}
	got, readErr := os.ReadFile(path)
	if readErr != nil {
		t.Fatal(readErr)
	}
	if string(got) != string(original) {
		t.Fatalf("target changed despite backup failure: %q", got)
	}
	if backups := backupFiles(t, dir); len(backups) != 0 {
		t.Fatalf("unexpected backup files: %v", backups)
	}
}

func TestWriteBackupFileCollisionSuffixes(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "doc.json")
	previous := backupClock
	backupClock = func() time.Time {
		return time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	}
	t.Cleanup(func() { backupClock = previous })

	p1, err := writeBackupFile(target, []byte("one"), 0o644)
	if err != nil {
		t.Fatal(err)
	}
	p2, err := writeBackupFile(target, []byte("two"), 0o644)
	if err != nil {
		t.Fatal(err)
	}
	if p1 == p2 {
		t.Fatalf("backup paths collided: %s", p1)
	}
	if filepath.Base(p1) != "doc.json.backup-20261226T120000Z" {
		t.Fatalf("backup name = %s", filepath.Base(p1))
	}
	if filepath.Base(p2) != "doc.json.backup-20261226T120000Z-1" {
		t.Fatalf("collision backup name = %s", filepath.Base(p2))
	}
	got1, _ := os.ReadFile(p1)
	got2, _ := os.ReadFile(p2)
	if string(got1) != "one" || string(got2) != "two" {
		t.Fatalf("backup contents = %q / %q", got1, got2)
	}
}

func TestSaveDocumentMissingExpectedFileConflicts(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "gone.json")
	expected := FileFingerprint{Size: 1, MTime: "2026-12-26T12:00:00Z", SHA256: strings.Repeat("0", 64)}
	svc := NewDocumentService("")
	resp, err := svc.SaveDocument(SaveRequest{
		Path:                path,
		Content:             "{\"title\":\"x\"}\n",
		ExpectedFingerprint: &expected,
	})
	if err != nil {
		t.Fatal(err)
	}
	if resp.Conflict == nil || resp.Conflict.Kind != "external-change" {
		t.Fatalf("expected external-change conflict for missing file, got %+v", resp)
	}
	if _, statErr := os.Stat(path); !os.IsNotExist(statErr) {
		t.Fatalf("conflict must not create file: %v", statErr)
	}
}
