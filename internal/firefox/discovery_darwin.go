//go:build darwin

package firefox

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

func platformLaunch(s *FirefoxService, rawURI string) (commandSpec, error) {
	if spec, present, err := overrideLaunch(s, rawURI); present {
		return spec, err
	}

	var bundles []string
	if s.bundleLookup != nil {
		bundles = append(bundles, s.bundleLookup()...)
	} else {
		bundles = append(bundles, defaultMacBundleCandidates()...)
	}
	bundles = append(bundles, "/Applications/Firefox.app")
	if home, err := os.UserHomeDir(); err == nil {
		bundles = append(bundles, filepath.Join(home, "Applications", "Firefox.app"))
	}
	candidates := make([]string, 0, len(bundles))
	for _, bundle := range bundles {
		if bundle != "" {
			candidates = append(candidates, filepath.Join(bundle, "Contents", "MacOS", "firefox"))
		}
	}
	// launchWithCandidates verifies each executable before Start, so a missing
	// app is reported here rather than lost in a short-lived `open` helper.
	return launchWithCandidates(s, rawURI, candidates)
}

func defaultMacBundleCandidates() []string {
	cmd := exec.Command("/usr/bin/mdfind", `kMDItemCFBundleIdentifier == "org.mozilla.firefox"`)
	output, err := cmd.Output()
	if err != nil {
		return nil
	}
	lines := strings.Split(strings.TrimSpace(string(output)), "\n")
	bundles := make([]string, 0, len(lines))
	for _, line := range lines {
		if bundle := strings.TrimSpace(line); bundle != "" {
			bundles = append(bundles, bundle)
		}
	}
	return bundles
}
