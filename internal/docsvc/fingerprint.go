package docsvc

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"time"
)

// ErrFileChangedWhileReading is returned when a file's size or mtime changes
// while it is being read, so bytes and fingerprint cannot be paired safely.
var ErrFileChangedWhileReading = errors.New("file changed while reading")

// readOnceFn is a variable so tests can inject concurrent-modification stats.
var readOnceFn = readOnce

// FileFingerprint identifies a file revision without decoding its contents.
// MTime is stored as a UTC RFC3339Nano string so it survives JSON transport
// without losing precision.
type FileFingerprint struct {
	Size   int64  `json:"size"`
	MTime  string `json:"mtime"`
	SHA256 string `json:"sha256"`
}

// FingerprintBytes computes a fingerprint for bytes with the supplied mtime.
func FingerprintBytes(data []byte, mtime time.Time) FileFingerprint {
	sum := sha256.Sum256(data)
	return FileFingerprint{
		Size:   int64(len(data)),
		MTime:  mtime.UTC().Format(time.RFC3339Nano),
		SHA256: hex.EncodeToString(sum[:]),
	}
}

// ReadFileRaw reads a file as raw bytes and returns its fingerprint. The file
// is opened once and stat'ed before and after reading so bytes and fingerprint
// describe the same stable revision; concurrent modification is retried a few
// times and then rejected.
func ReadFileRaw(path string) ([]byte, FileFingerprint, error) {
	const maxAttempts = 3
	for attempt := 0; attempt < maxAttempts; attempt++ {
		data, before, after, err := readOnceFn(path)
		if err != nil {
			return nil, FileFingerprint{}, err
		}
		if before.Size() == after.Size() && before.ModTime().Equal(after.ModTime()) {
			return data, FingerprintBytes(data, after.ModTime()), nil
		}
	}
	return nil, FileFingerprint{}, ErrFileChangedWhileReading
}

func readOnce(path string) ([]byte, os.FileInfo, os.FileInfo, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, nil, nil, err
	}
	defer f.Close()

	before, err := f.Stat()
	if err != nil {
		return nil, nil, nil, err
	}
	if before.IsDir() {
		return nil, nil, nil, &os.PathError{Op: "read", Path: path, Err: os.ErrInvalid}
	}

	data, err := io.ReadAll(f)
	if err != nil {
		return nil, nil, nil, err
	}
	after, err := f.Stat()
	if err != nil {
		return nil, nil, nil, err
	}
	return data, before, after, nil
}
