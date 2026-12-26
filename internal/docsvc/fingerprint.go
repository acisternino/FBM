package docsvc

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"os"
	"time"
)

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
// is opened once so size/mtime and bytes describe the same revision.
func ReadFileRaw(path string) ([]byte, FileFingerprint, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, FileFingerprint{}, err
	}
	defer f.Close()

	info, err := f.Stat()
	if err != nil {
		return nil, FileFingerprint{}, err
	}
	if info.IsDir() {
		return nil, FileFingerprint{}, &os.PathError{Op: "read", Path: path, Err: os.ErrInvalid}
	}

	data, err := io.ReadAll(f)
	if err != nil {
		return nil, FileFingerprint{}, err
	}
	return data, FingerprintBytes(data, info.ModTime()), nil
}
