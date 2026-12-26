package main

import "testing"

func TestStartupPath(t *testing.T) {
	cases := []struct {
		name string
		args []string
		want string
	}{
		{name: "none", args: nil, want: ""},
		{name: "flag only", args: []string{"--debug"}, want: ""},
		{name: "path", args: []string{"/tmp/bookmarks.json"}, want: "/tmp/bookmarks.json"},
		{name: "flag then path", args: []string{"--debug", "/tmp/bookmarks.json"}, want: "/tmp/bookmarks.json"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := startupPath(tc.args); got != tc.want {
				t.Fatalf("startupPath(%v) = %q, want %q", tc.args, got, tc.want)
			}
		})
	}
}
