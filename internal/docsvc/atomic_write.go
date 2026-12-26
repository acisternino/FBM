package docsvc

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
)

// WriteFileAtomic writes data to path via a temporary file in the same
// directory, fsync, and rename over the target. On Unix the directory is also
// fsynced so the rename is durable. A failure leaves any existing target
// untouched and removes the temporary file.
func WriteFileAtomic(path string, data []byte) (FileFingerprint, error) {
	absPath, err := filepath.Abs(path)
	if err != nil {
		return FileFingerprint{}, err
	}
	dir := filepath.Dir(absPath)

	mode := fs.FileMode(0o644)
	if info, statErr := os.Stat(absPath); statErr == nil {
		if info.IsDir() {
			return FileFingerprint{}, &os.PathError{Op: "write", Path: absPath, Err: errors.New("target is a directory")}
		}
		mode = info.Mode().Perm()
	} else if !errors.Is(statErr, os.ErrNotExist) {
		return FileFingerprint{}, statErr
	}

	tmp, err := os.CreateTemp(dir, ".fbm-*.tmp")
	if err != nil {
		return FileFingerprint{}, err
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()

	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return FileFingerprint{}, err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return FileFingerprint{}, err
	}
	if err := tmp.Chmod(mode); err != nil {
		_ = tmp.Close()
		return FileFingerprint{}, err
	}
	if err := tmp.Close(); err != nil {
		return FileFingerprint{}, err
	}

	if err := os.Rename(tmpName, absPath); err != nil {
		return FileFingerprint{}, err
	}
	cleanup = false

	if err := syncDir(dir); err != nil {
		return FileFingerprint{}, err
	}

	info, err := os.Stat(absPath)
	if err != nil {
		return FileFingerprint{}, err
	}
	return FingerprintBytes(data, info.ModTime()), nil
}

func syncDir(dir string) error {
	if runtime.GOOS == "windows" {
		// Windows has no portable directory fsync; MoveFileEx rename is enough
		// for the atomic write semantics we rely on.
		return nil
	}
	d, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer d.Close()
	if err := d.Sync(); err != nil {
		// Some filesystems do not support directory fsync; treat EINVAL as
		// non-fatal, but propagate real I/O errors.
		if errors.Is(err, os.ErrInvalid) {
			return nil
		}
		return err
	}
	return nil
}
