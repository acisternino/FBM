package docsvc

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// backupClock is injectable so tests can force timestamp collisions.
var backupClock = func() time.Time { return time.Now().UTC() }

// writeBackupFn is injectable so tests can simulate backup failure/abort.
var writeBackupFn = writeBackupFile

// writeBackupFile creates a mandatory unique timestamped backup next to the
// target before it is overwritten. Existing files are never overwritten: the
// name is collision-checked with O_EXCL and a numeric suffix if needed.
func writeBackupFile(targetPath string, data []byte, mode os.FileMode) (string, error) {
	dir := filepath.Dir(targetPath)
	base := filepath.Base(targetPath)
	// Match the file's original permissions (masking out write bits is not
	// applied; backup should be readable like the original).
	if mode == 0 {
		mode = 0o644
	}
	timestamp := backupClock().UTC().Format("20060102T150405Z")
	for attempt := 0; attempt < 1000; attempt++ {
		suffix := ""
		if attempt > 0 {
			suffix = fmt.Sprintf("-%d", attempt)
		}
		backupPath := filepath.Join(dir, fmt.Sprintf("%s.backup-%s%s", base, timestamp, suffix))
		f, err := os.OpenFile(backupPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode.Perm())
		if errors.Is(err, os.ErrExist) {
			continue
		}
		if err != nil {
			return "", err
		}
		if _, err := f.Write(data); err != nil {
			_ = f.Close()
			_ = os.Remove(backupPath)
			return "", err
		}
		if err := f.Sync(); err != nil {
			_ = f.Close()
			_ = os.Remove(backupPath)
			return "", err
		}
		if err := f.Close(); err != nil {
			_ = os.Remove(backupPath)
			return "", err
		}
		return backupPath, nil
	}
	return "", fmt.Errorf("unable to allocate unique backup path for %s", targetPath)
}

// createBackupForTarget reads current bytes and writes a backup next to the
// target. It returns the backup path.
func createBackupForTarget(targetPath string, data []byte, mode os.FileMode) (string, error) {
	return writeBackupFn(targetPath, data, mode)
}
