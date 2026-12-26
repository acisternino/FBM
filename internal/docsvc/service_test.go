package docsvc

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func sampleFixturePath(t *testing.T) string {
	t.Helper()
	_, filename, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("could not locate test source file")
	}
	return filepath.Join(filepath.Dir(filename), "..", "..", "testdata", "bookmarks-sample.json")
}

func TestOpenPathRoundTripsRawBytes(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "sample.json")
	raw := []byte("{\"guid\":\"root________\",\"title\":\"\",\"children\":[]}\n")
	if err := os.WriteFile(path, raw, 0o644); err != nil {
		t.Fatal(err)
	}

	svc := NewDocumentService("")
	opened, err := svc.OpenPath(path)
	if err != nil {
		t.Fatalf("OpenPath: %v", err)
	}
	if opened.Path != path {
		t.Fatalf("path = %q, want %q", opened.Path, path)
	}
	if opened.Content != string(raw) {
		t.Fatalf("content = %q, want %q", opened.Content, raw)
	}
	if opened.Fingerprint.Size != int64(len(raw)) {
		t.Fatalf("size = %d, want %d", opened.Fingerprint.Size, len(raw))
	}
	want := FingerprintBytes(raw, mustModTime(t, path))
	if opened.Fingerprint.SHA256 != want.SHA256 || opened.Fingerprint.MTime != want.MTime {
		t.Fatalf("fingerprint = %+v, want %+v", opened.Fingerprint, want)
	}
}

func TestOpenPathRejectsDirectory(t *testing.T) {
	svc := NewDocumentService("")
	if _, err := svc.OpenPath(t.TempDir()); err == nil {
		t.Fatal("expected error opening a directory")
	}
}

func TestSaveCopyToPathWritesRawContent(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "copy.json")
	content := "{\n  \"title\": \"copy\"\n}\n"

	svc := NewDocumentService("")
	saved, err := svc.SaveCopyToPath(target, content)
	if err != nil {
		t.Fatalf("SaveCopyToPath: %v", err)
	}
	if saved.Path != target {
		t.Fatalf("path = %q", saved.Path)
	}
	got, err := os.ReadFile(target)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != content {
		t.Fatalf("content = %q", got)
	}
	if saved.Fingerprint.Size != int64(len(content)) {
		t.Fatalf("fingerprint size = %d", saved.Fingerprint.Size)
	}
}

func TestOpenStartupBehavior(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "startup.json")
	if err := os.WriteFile(path, []byte("{}"), 0o644); err != nil {
		t.Fatal(err)
	}

	empty := NewDocumentService("")
	opened, err := empty.OpenStartup()
	if err != nil || opened != nil {
		t.Fatalf("empty startup = (%v, %v), want (nil, nil)", opened, err)
	}

	svc := NewDocumentService(path)
	opened, err = svc.OpenStartup()
	if err != nil {
		t.Fatalf("OpenStartup: %v", err)
	}
	if opened == nil || opened.Path != path || opened.Content != "{}" {
		t.Fatalf("unexpected startup result: %+v", opened)
	}
}

func TestOpenSampleReadOnly(t *testing.T) {
	path := sampleFixturePath(t)
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("sample fixture not available: %v", err)
	}
	beforeMod := info.ModTime()
	beforeSize := info.Size()

	svc := NewDocumentService("")
	opened, err := svc.OpenPath(path)
	if err != nil {
		t.Fatalf("OpenPath(sample): %v", err)
	}
	if opened.Fingerprint.Size != beforeSize {
		t.Fatalf("size = %d, want %d", opened.Fingerprint.Size, beforeSize)
	}
	if len(opened.Content) != int(beforeSize) {
		t.Fatalf("content length = %d, want %d", len(opened.Content), beforeSize)
	}
	if !bytes.Contains([]byte(opened.Content), []byte(`"root________"`)) {
		t.Fatal("sample content missing expected root guid")
	}

	after, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if !after.ModTime().Equal(beforeMod) || after.Size() != beforeSize {
		t.Fatal("sample fixture was modified by read-only test")
	}
}

func TestOpenPathRejectsInvalidUTF8(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "invalid.json")
	data := []byte(`{"title":"` + string([]byte{0xff}) + `"}`)
	if err := os.WriteFile(path, data, 0o644); err != nil {
		t.Fatal(err)
	}
	svc := NewDocumentService("")
	if _, err := svc.OpenPath(path); err == nil || !errors.Is(err, ErrInvalidUTF8) {
		t.Fatalf("OpenPath error = %v, want ErrInvalidUTF8", err)
	}
}

func TestOpenPathPreservesValidMultibyteAndEmoji(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "emoji.json")
	raw := []byte("{\"title\":\"café 😀\"}\n")
	if err := os.WriteFile(path, raw, 0o644); err != nil {
		t.Fatal(err)
	}
	svc := NewDocumentService("")
	opened, err := svc.OpenPath(path)
	if err != nil {
		t.Fatalf("OpenPath: %v", err)
	}
	if []byte(opened.Content) == nil || !bytes.Equal([]byte(opened.Content), raw) {
		t.Fatalf("content mismatch: %q", opened.Content)
	}
	if opened.Fingerprint.SHA256 != FingerprintBytes(raw, mustModTime(t, path)).SHA256 {
		t.Fatalf("fingerprint mismatch: %+v", opened.Fingerprint)
	}
}

func TestSaveCopyToPathRejectsInvalidUTF8(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "copy.json")
	svc := NewDocumentService("")
	if _, err := svc.SaveCopyToPath(target, string([]byte{0xff})); err == nil || !errors.Is(err, ErrInvalidUTF8) {
		t.Fatalf("SaveCopyToPath error = %v, want ErrInvalidUTF8", err)
	}
	if _, err := os.Stat(target); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("target should not be created on invalid input: %v", err)
	}
}

func TestSaveCopyToPathReportsCommittedWarning(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "copy.json")
	previous := syncDirectory
	syncDirectory = func(string) error { return errors.New("injected fsync failure") }
	t.Cleanup(func() { syncDirectory = previous })

	svc := NewDocumentService("")
	saved, err := svc.SaveCopyToPath(target, "{\n  \"title\": \"x\"\n}\n")
	if err != nil {
		t.Fatalf("SaveCopyToPath returned error instead of committed warning: %v", err)
	}
	if saved == nil || !strings.Contains(saved.Warning, "finalization failed") {
		t.Fatalf("saved warning = %+v", saved)
	}
	got, readErr := os.ReadFile(target)
	if readErr != nil {
		t.Fatal(readErr)
	}
	if string(got) != "{\n  \"title\": \"x\"\n}\n" {
		t.Fatalf("target content = %q", got)
	}
	if saved.Fingerprint.Size != int64(len(got)) {
		t.Fatalf("fingerprint size = %d", saved.Fingerprint.Size)
	}
}
