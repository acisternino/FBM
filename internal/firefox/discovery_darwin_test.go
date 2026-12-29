//go:build darwin

package firefox

import (
	"errors"
	"path/filepath"
	"testing"
)

func TestPlatformLaunchVerifiesDiscoveredBundleExecutable(t *testing.T) {
	unsetEnvironment(t, "FIREFOX_BIN")
	executable := filepath.Join("/custom", "Firefox.app", "Contents", "MacOS", "firefox")
	service := &FirefoxService{
		bundleLookup: func() []string { return []string{"/custom/Firefox.app"} },
		lookPath: func(name string) (string, error) {
			if name == executable {
				return name, nil
			}
			return "", errors.New("not found")
		},
	}
	spec, err := platformLaunch(service, "https://example.com")
	if err != nil {
		t.Fatal(err)
	}
	if spec.name != executable {
		t.Fatalf("executable = %q, want %q", spec.name, executable)
	}
}

func TestPlatformLaunchReportsMissingBundleBeforeStart(t *testing.T) {
	unsetEnvironment(t, "FIREFOX_BIN")
	service := &FirefoxService{
		bundleLookup: func() []string { return nil },
		lookPath:     func(string) (string, error) { return "", errors.New("missing") },
	}
	if _, err := platformLaunch(service, "https://example.com"); err == nil {
		t.Fatal("missing Firefox bundle did not return an error")
	}
}

func TestInvalidOverrideSkipsBundleLookup(t *testing.T) {
	t.Setenv("FIREFOX_BIN", "/missing/firefox")
	called := false
	service := &FirefoxService{
		bundleLookup: func() []string { called = true; return nil },
		lookPath:     func(string) (string, error) { return "", errors.New("missing") },
	}
	if _, err := platformLaunch(service, "https://example.com"); err == nil {
		t.Fatal("invalid override did not fail")
	}
	if called {
		t.Fatal("bundle lookup ran after invalid override")
	}
}
