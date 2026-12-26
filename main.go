package main

import (
	"embed"
	"log"
	"os"
	"strings"

	"fbm/internal/docsvc"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	svc := docsvc.NewDocumentService(startupPath(os.Args[1:]))

	app := application.New(application.Options{
		Name:        "fbm",
		Description: "Firefox Places bookmarks-backup editor",
		Services: []application.Service{
			application.NewService(svc),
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

	app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "fbm",
		Width:            1200,
		Height:           760,
		MinWidth:         900,
		MinHeight:        560,
		BackgroundColour: application.NewRGB(245, 245, 245),
		URL:              "/",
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
