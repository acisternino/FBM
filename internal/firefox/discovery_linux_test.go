//go:build linux

package firefox

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"testing"
)

func TestPlatformLaunchDiscoversFirefoxESR(t *testing.T) {
	unsetEnvironment(t, "FIREFOX_BIN")
	service := &FirefoxService{
		lookPath: func(name string) (string, error) {
			if name == "firefox-esr" {
				return "/usr/bin/firefox-esr", nil
			}
			return "", errors.New("not found")
		},
	}
	const uri = "https://example.com/a?x=1&y=2"
	spec, err := platformLaunch(service, uri)
	if err != nil {
		t.Fatal(err)
	}
	if spec.name != "/usr/bin/firefox-esr" || !reflect.DeepEqual(spec.args, []string{"--new-tab", uri}) {
		t.Fatalf("spec = %#v", spec)
	}
}

func TestPlatformLaunchUsesStandardLocationAndReportsMissing(t *testing.T) {
	unsetEnvironment(t, "FIREFOX_BIN")
	service := &FirefoxService{
		lookPath: func(name string) (string, error) {
			if name == "/usr/lib/firefox/firefox" {
				return name, nil
			}
			return "", errors.New("not found")
		},
	}
	if spec, err := platformLaunch(service, "https://example.com"); err != nil || spec.name != "/usr/lib/firefox/firefox" {
		t.Fatalf("standard location spec=%#v err=%v", spec, err)
	}

	service.lookPath = func(string) (string, error) { return "", errors.New("not found") }
	if _, err := platformLaunch(service, "https://example.com"); err == nil {
		t.Fatal("missing Firefox did not return an error")
	}
}

func TestOverrideUsesExactPathAndBarePathName(t *testing.T) {
	dir := t.TempDir()
	executable := filepath.Join(dir, "firefox-test")
	if err := os.WriteFile(executable, []byte("#!/bin/sh\nexit 0\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	service := &FirefoxService{lookPath: exec.LookPath}

	t.Setenv("FIREFOX_BIN", executable)
	exact, present, err := overrideLaunch(service, "https://example.com")
	if !present || err != nil || exact.name != executable {
		t.Fatalf("exact override spec=%#v present=%v err=%v", exact, present, err)
	}

	t.Setenv("FIREFOX_BIN", "firefox-test")
	t.Setenv("PATH", dir)
	bare, present, err := overrideLaunch(service, "https://example.com")
	if !present || err != nil || bare.name != executable {
		t.Fatalf("bare override spec=%#v present=%v err=%v", bare, present, err)
	}
}

func TestInvalidOverrideDoesNotTryDefaults(t *testing.T) {
	t.Setenv("FIREFOX_BIN", "/missing/firefox")
	calls := 0
	service := &FirefoxService{
		lookPath: func(string) (string, error) {
			calls++
			return "", errors.New("missing")
		},
	}
	if _, err := platformLaunch(service, "https://example.com"); err == nil {
		t.Fatal("invalid override did not fail")
	}
	if calls != 1 {
		t.Fatalf("lookup calls = %d, want only override", calls)
	}
}
