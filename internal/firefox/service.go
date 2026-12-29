// Package firefox provides the native, Firefox-specific HTTP(S) URL launcher.
// It never receives or interprets the bookmarks document.
package firefox

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"unicode/utf8"
)

type execCommand interface {
	Start() error
	Wait() error
}

type commandSpec struct {
	name string
	args []string
}

type platformLaunchFunc func(*FirefoxService, string) (commandSpec, error)

// FirefoxService is bound to the frontend. Its only document-adjacent input is
// one already-classified URI string; all Places semantics remain in TypeScript.
type FirefoxService struct {
	lookPath       func(string) (string, error)
	newCommand     func(string, ...string) execCommand
	start          func(execCommand) error
	platform       platformLaunchFunc
	bundleLookup   func() []string
	registryLookup func() []string
}

// NewFirefoxService constructs the production launcher.
func NewFirefoxService() *FirefoxService {
	return &FirefoxService{
		lookPath: exec.LookPath,
		newCommand: func(name string, args ...string) execCommand {
			return exec.Command(name, args...)
		},
		start:    startAndReap,
		platform: platformLaunch,
	}
}

// Open validates and opens one HTTP(S) URI in Firefox. Success means the
// process was launched, not that Firefox completed navigation.
func (s *FirefoxService) Open(rawURI string) error {
	if err := validateOpenURI(rawURI); err != nil {
		return fmt.Errorf("invalid Firefox URI: %w", err)
	}
	if s.platform == nil {
		return errors.New("Firefox platform launcher is not configured")
	}
	spec, err := s.platform(s, rawURI)
	if err != nil {
		return err
	}
	if s.newCommand == nil || s.start == nil {
		return errors.New("Firefox process launcher is not configured")
	}
	cmd := s.newCommand(spec.name, spec.args...)
	if err := s.start(cmd); err != nil {
		return fmt.Errorf("start Firefox: %w", err)
	}
	return nil
}

func startAndReap(cmd execCommand) error {
	if err := cmd.Start(); err != nil {
		return err
	}
	go func() { _ = cmd.Wait() }()
	return nil
}

// exec.LookPath uses the exact path when override contains a separator and
// searches PATH for a bare executable name. No command-line splitting occurs.
func overrideLaunch(s *FirefoxService, rawURI string) (commandSpec, bool, error) {
	override, present := os.LookupEnv("FIREFOX_BIN")
	if !present {
		return commandSpec{}, false, nil
	}
	if override == "" {
		return commandSpec{}, true, errors.New("FIREFOX_BIN is set but empty")
	}
	if s.lookPath == nil {
		return commandSpec{}, true, errors.New("Firefox executable lookup is not configured")
	}
	resolved, err := s.lookPath(override)
	if err != nil {
		return commandSpec{}, true, fmt.Errorf("invalid FIREFOX_BIN %q: %w", override, err)
	}
	return commandSpec{name: resolved, args: []string{"--new-tab", rawURI}}, true, nil
}

func launchWithCandidates(s *FirefoxService, rawURI string, candidates []string) (commandSpec, error) {
	if s.lookPath == nil {
		return commandSpec{}, errors.New("Firefox executable lookup is not configured")
	}
	for _, candidate := range candidates {
		if candidate == "" {
			continue
		}
		resolved, err := s.lookPath(candidate)
		if err == nil {
			return commandSpec{name: resolved, args: []string{"--new-tab", rawURI}}, nil
		}
	}
	return commandSpec{}, errors.New("Firefox could not be found; set FIREFOX_BIN")
}

func isRejectedRune(r rune) bool {
	return r <= 0x20 ||
		(r >= 0x7f && r <= 0x9f) ||
		(r >= 0xd800 && r <= 0xdfff) ||
		r == 0x00a0 ||
		r == 0x1680 ||
		(r >= 0x2000 && r <= 0x200a) ||
		r == 0x2028 ||
		r == 0x2029 ||
		r == 0x202f ||
		r == 0x205f ||
		r == 0x3000 ||
		r == 0xfeff
}

func validScheme(scheme string) bool {
	if scheme == "" || !isASCIILetter(scheme[0]) {
		return false
	}
	for i := 1; i < len(scheme); i++ {
		c := scheme[i]
		if !isASCIILetter(c) && (c < '0' || c > '9') && c != '+' && c != '.' && c != '-' {
			return false
		}
	}
	return true
}

func isASCIILetter(c byte) bool {
	return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
}

func validPort(port string) bool {
	if port == "" {
		return false
	}
	for i := 0; i < len(port); i++ {
		if port[i] < '0' || port[i] > '9' {
			return false
		}
	}
	value, err := strconv.ParseUint(port, 10, 32)
	return err == nil && value <= 65535
}

func validHTTPAuthority(authority string) bool {
	if authority == "" || strings.Contains(authority, `\`) {
		return false
	}
	hostPort := authority[strings.LastIndex(authority, "@")+1:]
	if hostPort == "" {
		return false
	}
	if strings.HasPrefix(hostPort, "[") {
		close := strings.Index(hostPort, "]")
		if close <= 1 {
			return false
		}
		remainder := hostPort[close+1:]
		if remainder == "" {
			return true
		}
		return strings.HasPrefix(remainder, ":") && validPort(remainder[1:])
	}
	if strings.ContainsAny(hostPort, "[]") {
		return false
	}
	firstColon := strings.Index(hostPort, ":")
	lastColon := strings.LastIndex(hostPort, ":")
	if firstColon != lastColon {
		return false
	}
	if lastColon < 0 {
		return len(hostPort) > 0
	}
	host := hostPort[:lastColon]
	port := hostPort[lastColon+1:]
	return host != "" && validPort(port)
}

func validateOpenURI(rawURI string) error {
	if rawURI == "" {
		return errors.New("bookmark URI is missing or empty")
	}
	if !utf8.ValidString(rawURI) {
		return errors.New("bookmark URI is not valid UTF-8")
	}
	for _, r := range rawURI {
		if isRejectedRune(r) {
			return errors.New("bookmark URI contains rejected control, whitespace, or surrogate characters")
		}
	}
	colon := strings.IndexByte(rawURI, ':')
	if colon <= 0 || !validScheme(rawURI[:colon]) {
		return errors.New("bookmark URI has no valid scheme")
	}
	scheme := strings.ToLower(rawURI[:colon])
	if scheme == "place" {
		return errors.New("Firefox place: smart queries are not supported by Open in Firefox")
	}
	if scheme != "http" && scheme != "https" {
		return fmt.Errorf("URI scheme %q is not supported by Open in Firefox", rawURI[:colon])
	}
	remainder := rawURI[colon+1:]
	if !strings.HasPrefix(remainder, "//") {
		return errors.New("HTTP(S) bookmarks require a literal // authority with a nonempty host")
	}
	afterSlashes := remainder[2:]
	end := strings.IndexAny(afterSlashes, "/?#")
	authority := afterSlashes
	if end >= 0 {
		authority = afterSlashes[:end]
	}
	if !validHTTPAuthority(authority) {
		return errors.New("HTTP(S) bookmarks require a valid authority with a nonempty host and valid port")
	}
	return nil
}
