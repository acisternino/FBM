.DEFAULT_GOAL := help

WAILS ?= wails3
UNAME_S := $(shell uname -s)

.PHONY: help dev build package appimage dmg sync-version check-version typecheck test test-e2e test-firefox check

help:
	@printf '%s\n' \
		'FBM development commands:' \
		'  make dev           Run the application in development mode' \
		'  make build         Create a production build' \
		'  make package       Package the application for the host platform' \
		'  make sync-version  Update generated files from VERSION' \
		'  make check-version Verify generated files without writing them' \
		'  make appimage      Create a Linux AppImage (Linux only; may download tools)' \
		'  make dmg           Create a macOS .app and DMG (macOS only)' \
		'  make typecheck     Type-check the frontend' \
		'  make test          Run Go and Vitest unit/component tests' \
		'  make test-e2e      Run Playwright tests in Chromium' \
		'  make test-firefox  Run real Firefox restore acceptance tests' \
		'  make check         Check version, typecheck, tests and Chromium E2E tests' \
		'  make help          Show this help'

sync-version:
	node frontend/scripts/sync-version.mjs

check-version:
	node frontend/scripts/sync-version.mjs --check

dev: check-version
	$(WAILS) task dev

build: check-version
	$(WAILS) task build

package: check-version
	$(WAILS) task package

appimage: check-version
dmg: check-version

ifeq ($(UNAME_S),Linux)
appimage:
	$(WAILS) task linux:create:appimage
else
appimage:
	@printf '%s\n' 'make appimage requires Linux (detected $(UNAME_S)).' >&2
	@exit 1
endif

ifeq ($(UNAME_S),Darwin)
dmg:
	$(WAILS) task darwin:package:dmg
else
dmg:
	@printf '%s\n' 'make dmg requires macOS (detected $(UNAME_S)).' >&2
	@exit 1
endif

typecheck:
	$(WAILS) task typecheck

test:
	$(WAILS) task test

test-e2e:
	$(WAILS) task test:e2e

test-firefox:
	$(WAILS) task test:firefox

check: check-version
	@$(MAKE) --no-print-directory typecheck
	@$(MAKE) --no-print-directory test
	@$(MAKE) --no-print-directory test-e2e
