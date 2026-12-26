package docsvc

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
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

// SaveRequest is the frontend's request to persist serialized document bytes.
// ExpectedFingerprint is set for same-path Save (and Save As onto the loaded
// path) so Go can detect external changes. OverwriteConfirmed is set only
// after the user explicitly confirmed overwriting a changed/existing target.
type SaveRequest struct {
	Path                string           `json:"path"`
	Content             string           `json:"content"`
	ExpectedFingerprint *FileFingerprint `json:"expectedFingerprint,omitempty"`
	OverwriteConfirmed  bool             `json:"overwriteConfirmed,omitempty"`
	IsSaveAs            bool             `json:"isSaveAs,omitempty"`
}

// SaveConflict tells the frontend that saving requires confirmation/reload
// before anything is written or backed up.
type SaveConflict struct {
	Kind               string           `json:"kind"` // "external-change" | "target-exists"
	Path               string           `json:"path"`
	Message            string           `json:"message"`
	CurrentFingerprint *FileFingerprint `json:"currentFingerprint,omitempty"`
}

// SaveDocumentResponse is either a completed save or a conflict requiring
// user confirmation. Exactly one field is populated.
type SaveDocumentResponse struct {
	Saved    *SavedFile    `json:"saved,omitempty"`
	Conflict *SaveConflict `json:"conflict,omitempty"`
}

// DocumentService is the thin file shell bound to the frontend. It only shows
// native dialogs and moves raw bytes; all document semantics live in TS.
type DocumentService struct {
	startupPath string
	mu          sync.Mutex
	backedUp    map[string]bool
}

// NewDocumentService constructs the service. startupPath is an optional CLI
// path opened automatically on launch.
func NewDocumentService(startupPath string) *DocumentService {
	return &DocumentService{
		startupPath: startupPath,
		backedUp:    make(map[string]bool),
	}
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

// ChooseSavePath shows the native Save As dialog and returns the chosen path
// (or "" on cancel) without writing anything, so the frontend can perform
// overwrite confirmation before calling SaveDocument.
func (s *DocumentService) ChooseSavePath(defaultName string) (string, error) {
	app := application.Get()
	if app == nil {
		return "", errors.New("application is not running")
	}
	name := strings.TrimSpace(defaultName)
	if name == "" {
		name = "bookmarks-copy.json"
	}
	dialog := app.Dialog.SaveFile().
		SetFilename(name).
		AddFilter("Firefox bookmarks backup (*.json)", "*.json")
	if win := app.Window.Current(); win != nil {
		dialog = dialog.AttachToWindow(win)
	}
	path, err := dialog.PromptForSingleSelection()
	if err != nil {
		return "", err
	}
	return path, nil
}

// SaveCopy shows the native Save As dialog and writes content as a legacy copy
// without conflict/backup handling. The UI uses ChooseSavePath + SaveDocument.
// It returns (nil, nil) when the user cancels.
func (s *DocumentService) SaveCopy(content string) (*SavedFile, error) {
	path, err := s.ChooseSavePath("bookmarks-copy.json")
	if err != nil {
		return nil, err
	}
	if path == "" {
		return nil, nil
	}
	return s.SaveCopyToPath(path, content)
}

func fingerprintsEqual(a, b FileFingerprint) bool {
	return a.Size == b.Size && a.MTime == b.MTime && a.SHA256 == b.SHA256
}

// SaveDocument writes serialized bytes to req.Path with fingerprint checking,
// mandatory backup on first overwrite per session/target, and atomic replace.
// Conflicts are returned in the response (no write occurs); errors abort
// without touching the original. A committed write whose post-rename
// finalization failed is returned as Saved with Warning, matching SaveCopyToPath.
func (s *DocumentService) SaveDocument(req SaveRequest) (*SaveDocumentResponse, error) {
	if !utf8.ValidString(req.Content) {
		return nil, fmt.Errorf("%s: %w", req.Path, ErrInvalidUTF8)
	}
	if strings.TrimSpace(req.Path) == "" {
		return nil, errors.New("save path is empty")
	}
	absPath, err := filepath.Abs(req.Path)
	if err != nil {
		return nil, err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if s.backedUp == nil {
		s.backedUp = make(map[string]bool)
	}

	info, statErr := os.Stat(absPath)
	exists := statErr == nil
	if statErr != nil && !errors.Is(statErr, os.ErrNotExist) {
		return nil, statErr
	}
	if exists && info.IsDir() {
		return nil, &os.PathError{Op: "write", Path: absPath, Err: errors.New("target is a directory")}
	}

	if exists {
		existingData, currentFP, readErr := ReadFileRaw(absPath)
		if readErr != nil {
			return nil, readErr
		}
		if req.ExpectedFingerprint != nil {
			if !fingerprintsEqual(currentFP, *req.ExpectedFingerprint) && !req.OverwriteConfirmed {
				fp := currentFP
				return &SaveDocumentResponse{
					Conflict: &SaveConflict{
						Kind:               "external-change",
						Path:               req.Path,
						Message:            "The file changed on disk since it was opened or last saved.",
						CurrentFingerprint: &fp,
					},
				}, nil
			}
		} else if !req.OverwriteConfirmed {
			fp := currentFP
			return &SaveDocumentResponse{
				Conflict: &SaveConflict{
					Kind:               "target-exists",
					Path:               req.Path,
					Message:            "The target file already exists.",
					CurrentFingerprint: &fp,
				},
			}, nil
		}
		if !s.backedUp[absPath] {
			if _, backupErr := createBackupForTarget(absPath, existingData, info.Mode().Perm()); backupErr != nil {
				return nil, fmt.Errorf("create mandatory backup before saving %s: %w", req.Path, backupErr)
			}
			s.backedUp[absPath] = true
		}
	} else {
		if req.ExpectedFingerprint != nil && !req.OverwriteConfirmed {
			return &SaveDocumentResponse{
				Conflict: &SaveConflict{
					Kind:               "external-change",
					Path:               req.Path,
					Message:            "The file no longer exists on disk.",
					CurrentFingerprint: nil,
				},
			}, nil
		}
		// New target: clear any stale backup flag so the first future overwrite
		// creates its mandatory backup.
		delete(s.backedUp, absPath)
	}

	fingerprint, writeErr := WriteFileAtomic(req.Path, []byte(req.Content))
	if writeErr != nil {
		var committed *CommittedWriteError
		if errors.As(writeErr, &committed) {
			saved := &SavedFile{
				Path:        req.Path,
				Fingerprint: committed.Fingerprint,
				Warning:     committed.Error(),
			}
			if req.IsSaveAs {
				delete(s.backedUp, absPath)
			}
			return &SaveDocumentResponse{Saved: saved}, nil
		}
		return nil, writeErr
	}
	// Save As resets the per-target backup flag for the newly chosen target.
	if req.IsSaveAs {
		delete(s.backedUp, absPath)
	}
	return &SaveDocumentResponse{
		Saved: &SavedFile{Path: req.Path, Fingerprint: fingerprint},
	}, nil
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
