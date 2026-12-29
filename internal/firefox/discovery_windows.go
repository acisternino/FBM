//go:build windows

package firefox

import (
	"os"
	"path/filepath"

	"golang.org/x/sys/windows/registry"
)

func platformLaunch(s *FirefoxService, rawURI string) (commandSpec, error) {
	if spec, present, err := overrideLaunch(s, rawURI); present {
		return spec, err
	}

	var candidates []string
	if s.registryLookup != nil {
		candidates = append(candidates, s.registryLookup()...)
	} else {
		candidates = append(candidates, windowsRegistryFirefoxPaths()...)
	}
	for _, variable := range []string{"PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"} {
		if base := os.Getenv(variable); base != "" {
			candidates = append(candidates, filepath.Join(base, "Mozilla Firefox", "firefox.exe"))
		}
	}
	return launchWithCandidates(s, rawURI, candidates)
}

func windowsRegistryFirefoxPaths() []string {
	var paths []string
	for _, root := range []registry.Key{registry.CURRENT_USER, registry.LOCAL_MACHINE} {
		for _, view := range []uint32{registry.WOW64_64KEY, registry.WOW64_32KEY} {
			paths = append(paths, readFirefoxRegistryRoot(root, view)...)
		}
	}
	return paths
}

func readFirefoxRegistryRoot(root registry.Key, view uint32) []string {
	key, err := registry.OpenKey(
		root,
		`SOFTWARE\Mozilla\Mozilla Firefox`,
		registry.QUERY_VALUE|registry.ENUMERATE_SUB_KEYS|view,
	)
	if err != nil {
		return nil
	}
	defer key.Close()
	versions, err := key.ReadSubKeyNames(-1)
	if err != nil {
		return nil
	}
	var paths []string
	for _, version := range versions {
		if path := readFirefoxMainPath(key, version, view); path != "" {
			paths = append(paths, path)
		}
	}
	return paths
}

func readFirefoxMainPath(key registry.Key, version string, view uint32) string {
	main, err := registry.OpenKey(key, version+`\Main`, registry.QUERY_VALUE|view)
	if err != nil {
		return ""
	}
	defer main.Close()
	path, _, err := main.GetStringValue("PathToExe")
	if err != nil {
		return ""
	}
	return path
}
