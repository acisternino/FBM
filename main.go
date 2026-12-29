package main

import (
	"embed"
	"log"
	"os"
	"strings"

	"FBM/internal/docsvc"
	"FBM/internal/firefox"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	svc := docsvc.NewDocumentService(startupPath(os.Args[1:]))
	preferencesSvc := docsvc.NewPreferencesService()
	firefoxSvc := firefox.NewFirefoxService()

	app := application.New(application.Options{
		Name:        "FBM",
		Description: "Firefox Places bookmarks-backup editor",
		Services: []application.Service{
			application.NewService(svc),
			application.NewService(preferencesSvc),
			application.NewService(firefoxSvc),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
	})

	// The shell provides its own in-window menu bar; install an empty native
	// menu so macOS does not add Wails' default native application menu.
	app.Menu.Set(application.NewMenu())

	win := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "FBM",
		Width:            1200,
		Height:           760,
		MinWidth:         900,
		MinHeight:        560,
		BackgroundColour: application.NewRGB(245, 245, 245),
		URL:              "/",
	})
	// Native window close is intercepted so the frontend can prompt for
	// unsaved changes. Application.Quit bypasses WindowClosing hooks, so a
	// confirmed quit still terminates without looping.
	win.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		event.Cancel()
		app.Event.Emit("FBM:close-requested")
	})

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}

func startupPath(args []string) string {
	for _, arg := range args {
		if arg == "" || strings.HasPrefix(arg, "-") {
			continue
		}
		return arg
	}
	return ""
}
