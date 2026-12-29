//go:build windows

package firefox

import (
	"errors"
	"testing"
)

func TestPlatformLaunchUsesInjectedRegistryPaths(t *testing.T) {
	unsetEnvironment(t, "FIREFOX_BIN")
	const executable = `C:\custom\firefox.exe`
	service := &FirefoxService{
		registryLookup: func() []string { return []string{executable} },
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

func TestInvalidOverrideSkipsRegistryLookup(t *testing.T) {
	t.Setenv("FIREFOX_BIN", `C:\missing\firefox.exe`)
	called := false
	service := &FirefoxService{
		registryLookup: func() []string { called = true; return nil },
		lookPath:       func(string) (string, error) { return "", errors.New("missing") },
	}
	if _, err := platformLaunch(service, "https://example.com"); err == nil {
		t.Fatal("invalid override did not fail")
	}
	if called {
		t.Fatal("registry lookup ran after invalid override")
	}
}
