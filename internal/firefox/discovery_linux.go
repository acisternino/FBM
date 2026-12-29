//go:build linux

package firefox

func platformLaunch(s *FirefoxService, rawURI string) (commandSpec, error) {
	if spec, present, err := overrideLaunch(s, rawURI); present {
		return spec, err
	}
	return launchWithCandidates(s, rawURI, []string{
		"firefox",
		"firefox-esr",
		"/usr/bin/firefox",
		"/usr/bin/firefox-esr",
		"/usr/lib/firefox/firefox",
		"/usr/lib/firefox-esr/firefox-esr",
	})
}
