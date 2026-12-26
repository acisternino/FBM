package docsvc

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"unicode/utf8"
)

// PreferencesService persists the application's preferences JSON under the OS
// user config directory. It transports raw UTF-8 bytes only; validation of the
// preferences document belongs to the frontend.
type PreferencesService struct {
	mu        sync.Mutex
	configDir string
	dirErr    error
}

// NewPreferencesService constructs the service using the OS user config
// directory plus the application directory (e.g. ~/.config/FBM on Linux).
func NewPreferencesService() *PreferencesService {
	base, err := os.UserConfigDir()
	if err != nil {
		return &PreferencesService{dirErr: fmt.Errorf("resolve user config directory: %w", err)}
	}
	return &PreferencesService{configDir: filepath.Join(base, "FBM")}
}

// newPreferencesServiceWithDir constructs the service rooted at an explicit
// directory. Used by tests so they never touch the real user config.
func newPreferencesServiceWithDir(dir string) *PreferencesService {
	return &PreferencesService{configDir: dir}
}

func (s *PreferencesService) preferencesPath() (string, error) {
	if s.dirErr != nil {
		return "", s.dirErr
	}
	if s.configDir == "" {
		return "", errors.New("preferences config directory is empty")
	}
	return filepath.Join(s.configDir, "preferences.json"), nil
}

// LoadPreferences returns the raw preferences JSON. A missing file is not an
// error and returns ("", nil). The content is never parsed or validated here.
func (s *PreferencesService) LoadPreferences() (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	path, err := s.preferencesPath()
	if err != nil {
		return "", err
	}
	data, readErr := os.ReadFile(path)
	if errors.Is(readErr, os.ErrNotExist) {
		return "", nil
	}
	if readErr != nil {
		return "", readErr
	}
	if !utf8.Valid(data) {
		return "", fmt.Errorf("%s: %w", path, ErrInvalidUTF8)
	}
	return string(data), nil
}

// SavePreferences atomically replaces preferences.json with raw. It rejects
// invalid UTF-8, ensures the config directory exists with 0700 permissions and
// writes the file with 0600 permissions (best-effort on non-POSIX platforms).
func (s *PreferencesService) SavePreferences(raw string) error {
	if !utf8.ValidString(raw) {
		return fmt.Errorf("preferences: %w", ErrInvalidUTF8)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	path, err := s.preferencesPath()
	if err != nil {
		return err
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	_, err = writeFileAtomicWithMode(path, []byte(raw), 0o600)
	return err
}
