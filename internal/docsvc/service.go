package docsvc

import (
	"errors"
	"fmt"
	"os"
	"unicode/utf8"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// ErrInvalidUTF8 is returned when document bytes are not valid UTF-8, so no
// lossy transport conversion can change content or fingerprints.
var ErrInvalidUTF8 = errors.New("invalid UTF-8")

// OpenedFile is the raw payload returned when a file is opened. Go never
// decodes or re-encodes Content; it is raw UTF-8 bytes transported as a string.
type OpenedFile struct {
	Path        string          `json:"path"`
	Content     string          `json:"content"`
	Fingerprint FileFingerprint `json:"fingerprint"`
}

// SavedFile describes a file written by the service. Warning is set when the
// write was committed but a post-rename durability/finalization step failed.
type SavedFile struct {
	Path        string          `json:"path"`
	Fingerprint FileFingerprint `json:"fingerprint"`
	Warning     string          `json:"warning,omitempty"`
}

// DocumentService is the thin file shell bound to the frontend. It only shows
// native dialogs and moves raw bytes; all document semantics live in TS.
type DocumentService struct {
	startupPath string
}

// NewDocumentService constructs the service. startupPath is an optional CLI
// path opened automatically on launch.
func NewDocumentService(startupPath string) *DocumentService {
	return &DocumentService{startupPath: startupPath}
}

// Open shows the native open dialog, then reads the chosen file as raw bytes.
// It returns (nil, nil) when the user cancels.
func (s *DocumentService) Open() (*OpenedFile, error) {
	app := application.Get()
	if app == nil {
		return nil, errors.New("application is not running")
	}
	dialog := app.Dialog.OpenFile().
		CanChooseFiles(true).
		CanChooseDirectories(false).
		SetTitle("Open Firefox bookmarks backup").
		AddFilter("Firefox bookmarks backup (*.json)", "*.json")
	if win := app.Window.Current(); win != nil {
		dialog = dialog.AttachToWindow(win)
	}
	path, err := dialog.PromptForSingleSelection()
	if err != nil {
		return nil, err
	}
	if path == "" {
		return nil, nil
	}
	return s.OpenPath(path)
}

// OpenPath reads a file directly as raw bytes with its fingerprint.
func (s *DocumentService) OpenPath(path string) (*OpenedFile, error) {
	data, fingerprint, err := ReadFileRaw(path)
	if err != nil {
		return nil, err
	}
	if !utf8.Valid(data) {
		return nil, fmt.Errorf("%s: %w", path, ErrInvalidUTF8)
	}
	return &OpenedFile{
		Path:        path,
		Content:     string(data),
		Fingerprint: fingerprint,
	}, nil
}

// OpenStartup opens the CLI path supplied at launch, if any.
func (s *DocumentService) OpenStartup() (*OpenedFile, error) {
	if s.startupPath == "" {
		return nil, nil
	}
	if _, err := os.Stat(s.startupPath); err != nil {
		return nil, err
	}
	return s.OpenPath(s.startupPath)
}

// SaveCopy shows the native Save As dialog and writes content as a copy.
// The frontend formats the bytes; this method only transports and writes them
// atomically. It returns (nil, nil) when the user cancels.
func (s *DocumentService) SaveCopy(content string) (*SavedFile, error) {
	app := application.Get()
	if app == nil {
		return nil, errors.New("application is not running")
	}
	dialog := app.Dialog.SaveFile().
		SetFilename("bookmarks-copy.json").
		AddFilter("Firefox bookmarks backup (*.json)", "*.json")
	if win := app.Window.Current(); win != nil {
		dialog = dialog.AttachToWindow(win)
	}
	path, err := dialog.PromptForSingleSelection()
	if err != nil {
		return nil, err
	}
	if path == "" {
		return nil, nil
	}
	return s.SaveCopyToPath(path, content)
}

// SaveCopyToPath writes content to an explicit path atomically.
func (s *DocumentService) SaveCopyToPath(path, content string) (*SavedFile, error) {
	if !utf8.ValidString(content) {
		return nil, fmt.Errorf("%s: %w", path, ErrInvalidUTF8)
	}
	fingerprint, err := WriteFileAtomic(path, []byte(content))
	if err != nil {
		var committed *CommittedWriteError
		if errors.As(err, &committed) {
			return &SavedFile{
				Path:        path,
				Fingerprint: committed.Fingerprint,
				Warning:     committed.Error(),
			}, nil
		}
		return nil, err
	}
	return &SavedFile{Path: path, Fingerprint: fingerprint}, nil
}
