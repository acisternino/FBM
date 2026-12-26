package docsvc

import (
	"bytes"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestWriteFileAtomicWritesExactBytes(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "copy.json")

	content := []byte("{\n  \"title\": \"A & B < C > D\",\n  \"emoji\": \"😀\"\n}\n")
	fp, err := WriteFileAtomic(target, content)
	if err != nil {
		t.Fatalf("WriteFileAtomic: %v", err)
	}

	got, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}
	if !bytes.Equal(got, content) {
		t.Fatalf("written bytes differ:\ngot  %q\nwant %q", got, content)
	}
	if fp.Size != int64(len(content)) {
		t.Fatalf("fingerprint size = %d, want %d", fp.Size, len(content))
	}
	wantFP := FingerprintBytes(content, mustModTime(t, target))
	if fp.SHA256 != wantFP.SHA256 {
		t.Fatalf("sha256 = %s, want %s", fp.SHA256, wantFP.SHA256)
	}
	if fp.MTime != wantFP.MTime {
		t.Fatalf("mtime = %s, want %s", fp.MTime, wantFP.MTime)
	}
}

func TestWriteFileAtomicOverwritesAndLeavesNoTempFiles(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "bookmarks.json")
	if err := os.WriteFile(target, []byte("old"), 0o640); err != nil {
		t.Fatal(err)
	}

	content := []byte("new content\n")
	if _, err := WriteFileAtomic(target, content); err != nil {
		t.Fatalf("WriteFileAtomic: %v", err)
	}
	got, err := os.ReadFile(target)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "new content\n" {
		t.Fatalf("content = %q", got)
	}

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != "bookmarks.json" {
		names := make([]string, 0, len(entries))
		for _, e := range entries {
			names = append(names, e.Name())
		}
		t.Fatalf("unexpected files after write: %v", names)
	}
}

func TestWriteFileAtomicFailureKeepsTargetAndRemovesTemp(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "keep.json")
	original := []byte("original")
	if err := os.WriteFile(target, original, 0o644); err != nil {
		t.Fatal(err)
	}

	// Renaming a regular file over an existing directory fails, leaving the
	// directory and any pre-existing contents untouched.
	blockingDir := filepath.Join(dir, "not-a-file")
	if err := os.Mkdir(blockingDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := WriteFileAtomic(blockingDir, []byte("nope")); err == nil {
		t.Fatal("expected error writing over a directory")
	}

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 2 {
		var names []string
		for _, e := range entries {
			names = append(names, e.Name())
		}
		t.Fatalf("unexpected files after failed write: %v", names)
	}
	got, err := os.ReadFile(target)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, original) {
		t.Fatalf("target changed after failed write: %q", got)
	}
}

func TestWriteFileAtomicFailsWhenTargetDirectoryIsReadOnly(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("running as root ignores directory permissions")
	}
	if runtime.GOOS == "windows" {
		t.Skip("POSIX permission test")
	}
	dir := t.TempDir()
	target := filepath.Join(dir, "file.json")
	if err := os.WriteFile(target, []byte("original"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(dir, 0o555); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(dir, 0o755) })

	if _, err := WriteFileAtomic(target, []byte("replacement")); err == nil {
		t.Fatal("expected permission error")
	}
	_ = os.Chmod(dir, 0o755)
	got, err := os.ReadFile(target)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "original" {
		t.Fatalf("target changed on failure: %q", got)
	}
}

func TestFingerprintBytesKnownSHA(t *testing.T) {
	data := []byte("abc")
	mt := time.Date(2026, 12, 26, 12, 0, 0, 123456789, time.UTC)
	fp := FingerprintBytes(data, mt)
	const wantSHA = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
	if fp.SHA256 != wantSHA {
		t.Fatalf("sha = %s, want %s", fp.SHA256, wantSHA)
	}
	if fp.Size != 3 {
		t.Fatalf("size = %d", fp.Size)
	}
	if !strings.HasPrefix(fp.MTime, "2026-12-26T12:00:00.123456789Z") {
		t.Fatalf("mtime = %q", fp.MTime)
	}
}

func TestReadFileRawMatchesBytesAndFingerprint(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "fixture.json")
	data := []byte(`{"a":1,"raw":"&<>"}`)
	if err := os.WriteFile(path, data, 0o644); err != nil {
		t.Fatal(err)
	}

	got, fp, err := ReadFileRaw(path)
	if err != nil {
		t.Fatalf("ReadFileRaw: %v", err)
	}
	if !bytes.Equal(got, data) {
		t.Fatalf("bytes differ: %q", got)
	}
	if fp.SHA256 != FingerprintBytes(data, mustModTime(t, path)).SHA256 {
		t.Fatalf("fingerprint mismatch: %+v", fp)
	}
}

func mustModTime(t *testing.T, path string) time.Time {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.ModTime()
}

func TestWriteFileAtomicPostRenameFailureReturnsCommittedError(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "committed.json")
	if err := os.WriteFile(target, []byte("old"), 0o644); err != nil {
		t.Fatal(err)
	}
	previous := syncDirectory
	syncDirectory = func(string) error { return errors.New("injected fsync failure") }
	t.Cleanup(func() { syncDirectory = previous })

	content := []byte("new committed content\n")
	fp, err := WriteFileAtomic(target, content)
	if err == nil {
		t.Fatal("expected committed warning error")
	}
	var committed *CommittedWriteError
	if !errors.As(err, &committed) {
		t.Fatalf("error = %T %v, want *CommittedWriteError", err, err)
	}
	got, readErr := os.ReadFile(target)
	if readErr != nil {
		t.Fatal(readErr)
	}
	if !bytes.Equal(got, content) {
		t.Fatalf("target was not replaced atomically: %q", got)
	}
	if fp.SHA256 != FingerprintBytes(content, mustModTime(t, target)).SHA256 {
		t.Fatalf("returned fingerprint = %+v", fp)
	}
	if committed.Fingerprint.SHA256 != fp.SHA256 {
		t.Fatalf("committed fingerprint mismatch: %+v vs %+v", committed.Fingerprint, fp)
	}
	if !strings.Contains(committed.Error(), "finalization failed") {
		t.Fatalf("unexpected message: %s", committed.Error())
	}
}

func TestReadFileRawRejectsConcurrentModification(t *testing.T) {
	previous := readOnceFn
	modA := time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	modB := modA.Add(time.Second)
	makeInfo := func(mod time.Time) os.FileInfo { return fakeFileInfo{mod: mod, size: 3} }
	calls := 0
	readOnceFn = func(path string) ([]byte, os.FileInfo, os.FileInfo, error) {
		calls++
		return []byte("abc"), makeInfo(modA), makeInfo(modB), nil
	}
	t.Cleanup(func() { readOnceFn = previous })
	if _, _, err := ReadFileRaw("ignored"); !errors.Is(err, ErrFileChangedWhileReading) {
		t.Fatalf("err = %v, want ErrFileChangedWhileReading", err)
	}
	if calls != 3 {
		t.Fatalf("read attempts = %d, want 3", calls)
	}
}

type fakeFileInfo struct {
	mod  time.Time
	size int64
}

func (f fakeFileInfo) Name() string       { return "fake" }
func (f fakeFileInfo) Size() int64        { return f.size }
func (f fakeFileInfo) Mode() fs.FileMode  { return 0o644 }
func (f fakeFileInfo) ModTime() time.Time { return f.mod }
func (f fakeFileInfo) IsDir() bool        { return false }
func (f fakeFileInfo) Sys() any           { return nil }
