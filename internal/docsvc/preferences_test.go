package docsvc

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestPreferencesMissingFileReturnsEmpty(t *testing.T) {
	dir := t.TempDir()
	svc := newPreferencesServiceWithDir(filepath.Join(dir, "FBM"))
	raw, err := svc.LoadPreferences()
	if err != nil {
		t.Fatalf("LoadPreferences: %v", err)
	}
	if raw != "" {
		t.Fatalf("raw = %q, want empty", raw)
	}
	// A read must not create the directory or file.
	if _, err := os.Stat(filepath.Join(dir, "FBM")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("missing read created config dir: %v", err)
	}
}

func TestPreferencesSaveLoadRoundTripAndPermissions(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "FBM")
	svc := newPreferencesServiceWithDir(dir)
	content := "{\n  \"version\": 1,\n  \"appearance\": {\n    \"fontSize\": 18,\n    \"theme\": \"system\"\n  },\n  \"save\": {\n    \"format\": \"linearized\"\n  }\n}\n"
	if err := svc.SavePreferences(content); err != nil {
		t.Fatalf("SavePreferences: %v", err)
	}
	raw, err := svc.LoadPreferences()
	if err != nil {
		t.Fatalf("LoadPreferences: %v", err)
	}
	if raw != content {
		t.Fatalf("raw = %q, want %q", raw, content)
	}

	path := filepath.Join(dir, "preferences.json")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}
	if string(data) != content {
		t.Fatalf("file content = %q, want %q", data, content)
	}

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != "preferences.json" {
		names := make([]string, 0, len(entries))
		for _, entry := range entries {
			names = append(names, entry.Name())
		}
		t.Fatalf("unexpected files after save: %v", names)
	}

	if runtime.GOOS != "windows" {
		dirInfo, err := os.Stat(dir)
		if err != nil {
			t.Fatal(err)
		}
		if dirInfo.Mode().Perm() != 0o700 {
			t.Fatalf("dir mode = %o, want 700", dirInfo.Mode().Perm())
		}
		fileInfo, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		if fileInfo.Mode().Perm() != 0o600 {
			t.Fatalf("file mode = %o, want 600", fileInfo.Mode().Perm())
		}
	}
}

func TestPreferencesSaveEnforcesPrivateModeOnExistingFile(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX permission test")
	}
	dir := t.TempDir()
	svc := newPreferencesServiceWithDir(dir)
	if err := svc.SavePreferences("first"); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "preferences.json")
	if err := os.Chmod(path, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := svc.SavePreferences("second"); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("file mode = %o, want 600", info.Mode().Perm())
	}
	raw, err := svc.LoadPreferences()
	if err != nil {
		t.Fatal(err)
	}
	if raw != "second" {
		t.Fatalf("raw = %q, want second", raw)
	}
}

func TestPreferencesRejectInvalidUTF8(t *testing.T) {
	dir := t.TempDir()
	svc := newPreferencesServiceWithDir(dir)
	if err := svc.SavePreferences(string([]byte{0xff, 0xfe})); !errors.Is(err, ErrInvalidUTF8) {
		t.Fatalf("SavePreferences error = %v, want ErrInvalidUTF8", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "preferences.json")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("invalid write created preferences file: %v", err)
	}

	if err := os.WriteFile(filepath.Join(dir, "preferences.json"), []byte{0xff, 0xfe}, 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.LoadPreferences(); !errors.Is(err, ErrInvalidUTF8) {
		t.Fatalf("LoadPreferences error = %v, want ErrInvalidUTF8", err)
	}
}

func TestPreferencesSaveFailureRemovesTempFile(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX permission test")
	}
	if os.Geteuid() == 0 {
		t.Skip("running as root ignores directory permissions")
	}
	base := t.TempDir()
	dir := filepath.Join(base, "FBM")
	if err := os.Mkdir(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(dir, 0o500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(dir, 0o700) })

	svc := newPreferencesServiceWithDir(dir)
	if err := svc.SavePreferences("{}"); err == nil {
		t.Fatal("expected save failure in read-only directory")
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		names := make([]string, 0, len(entries))
		for _, entry := range entries {
			names = append(names, entry.Name())
		}
		t.Fatalf("leftover files after failed save: %v", names)
	}
}

func TestPreferencesSaveTargetIsDirectoryFails(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "preferences.json")
	if err := os.Mkdir(target, 0o700); err != nil {
		t.Fatal(err)
	}
	svc := newPreferencesServiceWithDir(dir)
	if err := svc.SavePreferences("{}"); err == nil {
		t.Fatal("expected error when preferences.json is a directory")
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != "preferences.json" {
		t.Fatalf("unexpected entries after failed save: %v", entries)
	}
}

func TestPreferencesUsesUserConfigDirLayout(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX environment layout test")
	}
	base := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", base)
	svc := NewPreferencesService()
	if err := svc.SavePreferences("{}"); err != nil {
		t.Fatalf("SavePreferences: %v", err)
	}
	expected := filepath.Join(base, "FBM", "preferences.json")
	if _, err := os.Stat(expected); err != nil {
		t.Fatalf("expected preferences at %s: %v", expected, err)
	}
}
