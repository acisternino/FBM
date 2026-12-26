package docsvc

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"time"
)

// CommittedWriteError reports a failure that happened after the atomic rename
// already replaced the target. The new file is in place; durability or
// post-write confirmation failed.
type CommittedWriteError struct {
	Path        string
	Fingerprint FileFingerprint
	Err         error
}

func (e *CommittedWriteError) Error() string {
	return fmt.Sprintf("write to %s was committed but finalization failed: %v", e.Path, e.Err)
}

func (e *CommittedWriteError) Unwrap() error { return e.Err }

// syncDirectory is a variable so tests can inject post-rename failures.
var syncDirectory = syncDir

// WriteFileAtomic writes data to path via a temporary file in the same
// directory, fsync, and rename over the target. On Unix the directory is also
// fsynced so the rename is durable. A failure before rename leaves any existing
// target untouched and removes the temporary file. A failure after rename is
// returned as *CommittedWriteError so callers can report the committed state
// accurately. An existing target keeps its permission bits; a new target uses
// 0644.
func WriteFileAtomic(path string, data []byte) (FileFingerprint, error) {
	absPath, err := filepath.Abs(path)
	if err != nil {
		return FileFingerprint{}, err
	}

	mode := fs.FileMode(0o644)
	if info, statErr := os.Stat(absPath); statErr == nil {
		if info.IsDir() {
			return FileFingerprint{}, &os.PathError{Op: "write", Path: absPath, Err: errors.New("target is a directory")}
		}
		mode = info.Mode().Perm()
	} else if !errors.Is(statErr, os.ErrNotExist) {
		return FileFingerprint{}, statErr
	}
	return writeFileAtomicAbs(absPath, data, mode)
}

// writeFileAtomicWithMode writes data atomically with an explicit permission
// mode regardless of any existing target's mode. Used for config files that
// must remain private (0600).
func writeFileAtomicWithMode(path string, data []byte, mode fs.FileMode) (FileFingerprint, error) {
	absPath, err := filepath.Abs(path)
	if err != nil {
		return FileFingerprint{}, err
	}
	if info, statErr := os.Stat(absPath); statErr == nil {
		if info.IsDir() {
			return FileFingerprint{}, &os.PathError{Op: "write", Path: absPath, Err: errors.New("target is a directory")}
		}
	} else if !errors.Is(statErr, os.ErrNotExist) {
		return FileFingerprint{}, statErr
	}
	return writeFileAtomicAbs(absPath, data, mode)
}

func writeFileAtomicAbs(absPath string, data []byte, mode fs.FileMode) (FileFingerprint, error) {
	dir := filepath.Dir(absPath)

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
		if runtime.GOOS != "windows" {
			_ = tmp.Close()
			return FileFingerprint{}, err
		}
	}
	if err := tmp.Close(); err != nil {
		return FileFingerprint{}, err
	}

	if err := os.Rename(tmpName, absPath); err != nil {
		return FileFingerprint{}, err
	}
	cleanup = false

	fpAfter := func() FileFingerprint {
		if info, statErr := os.Stat(absPath); statErr == nil {
			return FingerprintBytes(data, info.ModTime())
		}
		return FingerprintBytes(data, time.Time{})
	}

	if err := syncDirectory(dir); err != nil {
		fp := fpAfter()
		return fp, &CommittedWriteError{
			Path:        absPath,
			Fingerprint: fp,
			Err:         fmt.Errorf("directory fsync failed: %w", err),
		}
	}

	info, err := os.Stat(absPath)
	if err != nil {
		fp := fpAfter()
		return fp, &CommittedWriteError{
			Path:        absPath,
			Fingerprint: fp,
			Err:         fmt.Errorf("post-write stat failed: %w", err),
		}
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
