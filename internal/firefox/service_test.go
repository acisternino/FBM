package firefox

import (
	"errors"
	"os"
	"strings"
	"testing"
	"time"
)

type fakeCommand struct {
	startErr error
	waitErr  error
	started  bool
	waited   chan struct{}
}

func (c *fakeCommand) Start() error {
	c.started = true
	return c.startErr
}

func (c *fakeCommand) Wait() error {
	if c.waited != nil {
		close(c.waited)
	}
	return c.waitErr
}

func unsetEnvironment(t *testing.T, key string) {
	t.Helper()
	old, present := os.LookupEnv(key)
	if err := os.Unsetenv(key); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if present {
			_ = os.Setenv(key, old)
		} else {
			_ = os.Unsetenv(key)
		}
	})
}

func TestValidateOpenURIAcceptedVectors(t *testing.T) {
	valid := []string{
		"http://example.com",
		"HTTPS://example.com/a?x=1&y=%20#z",
		"https://user:pass@example.com:443/path",
		"http://localhost:8080/",
		"https://example.com:0/",
		"https://example.com:00080/",
		"https://[::1]",
		"https://[::1]:8443/a",
		"https://bücher.example/✓",
	}
	for _, uri := range valid {
		t.Run(uri, func(t *testing.T) {
			if err := validateOpenURI(uri); err != nil {
				t.Fatalf("validateOpenURI(%q) rejected valid URI: %v", uri, err)
			}
		})
	}
}

func TestValidateOpenURIRejectedVectors(t *testing.T) {
	invalid := []string{
		"",
		"example.com",
		"https:foo",
		"https:/path",
		"https:///path",
		"https://",
		"https://user@:80",
		"https://example.com:",
		"https://example.com:abc",
		"https://example.com:65536",
		"https://::1/",
		"https://[::1",
		"https://[]/",
		"https://exa mple.com",
		"https://example.com/\n",
		"https://example.com/\x00",
		"https://example.com/\u0085",
		"https://example.com/\u00a0",
		"https://example.com/\u1680",
		"https://example.com/\u2000",
		"https://example.com/\u2028",
		"https://example.com/\u202f",
		"https://example.com/\u205f",
		"https://example.com/\u3000",
		"https://example.com/\ufeff",
		"javascript:alert(1)",
		"data:text/html,hello",
		"file:///etc/passwd",
		"ftp://example.com/file",
		"custom:value",
		"place:parent=menu________&queryType=1",
		"PLACE:?parent=menu________",
		"place:",
		"place:?",
		string([]byte{0xff}),
	}
	for _, uri := range invalid {
		t.Run(strings.ReplaceAll(uri, "/", "_"), func(t *testing.T) {
			if err := validateOpenURI(uri); err == nil {
				t.Fatalf("validateOpenURI(%q) accepted invalid URI", uri)
			}
		})
	}
}

func TestOpenRejectsPlaceBeforePlatformCall(t *testing.T) {
	called := false
	service := &FirefoxService{
		platform: func(_ *FirefoxService, _ string) (commandSpec, error) {
			called = true
			return commandSpec{}, nil
		},
	}
	err := service.Open("place:parent=menu________&queryType=1")
	if err == nil || !strings.Contains(err.Error(), "smart queries are not supported") {
		t.Fatalf("Open(place:) error = %v", err)
	}
	if called {
		t.Fatal("platform launcher was called for place: URI")
	}
}

func TestOpenPreservesOriginalURIAndArguments(t *testing.T) {
	const uri = "HTTPS://bücher.example/✓?a=1&b=%20"
	var gotName string
	var gotArgs []string
	started := false
	service := &FirefoxService{
		platform: func(_ *FirefoxService, raw string) (commandSpec, error) {
			if raw != uri {
				t.Fatalf("platform received normalized URI %q", raw)
			}
			return commandSpec{name: "/opt/firefox", args: []string{"--new-tab", raw}}, nil
		},
		newCommand: func(name string, args ...string) execCommand {
			gotName = name
			gotArgs = append([]string(nil), args...)
			return &fakeCommand{}
		},
		start: func(_ execCommand) error {
			started = true
			return nil
		},
	}
	if err := service.Open(uri); err != nil {
		t.Fatal(err)
	}
	if !started || gotName != "/opt/firefox" {
		t.Fatalf("started=%v name=%q", started, gotName)
	}
	if len(gotArgs) != 2 || gotArgs[0] != "--new-tab" || gotArgs[1] != uri {
		t.Fatalf("arguments = %#v", gotArgs)
	}
}

func TestStartAndReap(t *testing.T) {
	cmd := &fakeCommand{waited: make(chan struct{})}
	if err := startAndReap(cmd); err != nil {
		t.Fatal(err)
	}
	if !cmd.started {
		t.Fatal("command was not started")
	}
	select {
	case <-cmd.waited:
	case <-time.After(time.Second):
		t.Fatal("command was not reaped")
	}

	startErr := errors.New("start failed")
	failed := &fakeCommand{startErr: startErr, waited: make(chan struct{})}
	if err := startAndReap(failed); !errors.Is(err, startErr) {
		t.Fatalf("start error = %v", err)
	}
	select {
	case <-failed.waited:
		t.Fatal("Wait called after Start failure")
	default:
	}
}

func TestOverrideErrorsDoNotFallBack(t *testing.T) {
	t.Setenv("FIREFOX_BIN", "")
	service := &FirefoxService{lookPath: func(string) (string, error) { return "", nil }}
	if _, present, err := overrideLaunch(service, "https://example.com"); !present || err == nil {
		t.Fatalf("empty override present=%v err=%v", present, err)
	}

	t.Setenv("FIREFOX_BIN", "/missing/firefox")
	service.lookPath = func(string) (string, error) { return "", errors.New("missing") }
	if _, present, err := overrideLaunch(service, "https://example.com"); !present || err == nil || !strings.Contains(err.Error(), "invalid FIREFOX_BIN") {
		t.Fatalf("invalid override present=%v err=%v", present, err)
	}
}
