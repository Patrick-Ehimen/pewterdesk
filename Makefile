# pewterdesk - task runner
#
# A thin, discoverable wrapper over pnpm and cargo. Every target here shells out
# to the underlying tool rather than reimplementing it, so `make` and the
# pnpm scripts can never drift apart. Run `make` on its own for the menu.
#
# Targeted at GNU Make 3.81 (the version macOS ships), so no .ONESHELL and no
# 4.x-only builtins.

PNPM        := pnpm
CARGO       := cargo
DESKTOP_PKG := @pewterdesk/desktop
WEB_PKG     := @pewterdesk/web
SRC_TAURI   := apps/desktop/src-tauri
ICON_SRC    := ../../assets/icon/pewterdesk-icon-dark-1024.png
DEV_PORT    := 1420

# PewterDesk Cloud's project (supabase/README.md): fixed when the app is
# built, so every cargo and tauri build here gets it from .env.cloud.
-include .env.cloud
export PEWTERDESK_CLOUD_URL PEWTERDESK_CLOUD_KEY

.DEFAULT_GOAL := help

# ---------------------------------------------------------------------------

##@ Getting started

.PHONY: help
help: ## Show this help
	@awk 'BEGIN {FS = ":.*##"; printf "\npewterdesk - make <target>\n"} \
		/^[a-zA-Z_0-9-]+:.*?##/ { printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2 } \
		/^##@/ { printf "\n\033[1m%s\033[0m\n", substr($$0, 5) } \
		END { printf "\n" }' $(MAKEFILE_LIST)

.PHONY: install
install: ## Install workspace dependencies (also enables the git hooks)
	$(PNPM) install

.PHONY: doctor
doctor: ## Check that the local toolchain can actually build and run the app
	@echo "node    $$(node --version 2>/dev/null || echo 'MISSING - need >= 22.12')"
	@echo "pnpm    $$(pnpm --version 2>/dev/null || echo 'MISSING - corepack enable')"
	@echo "cargo   $$(cargo --version 2>/dev/null || echo 'MISSING - https://rustup.rs')"
	@echo "rustc   $$(rustc --version 2>/dev/null || echo MISSING)"
	@printf 'tauri   '
	@$(PNPM) --filter $(DESKTOP_PKG) exec tauri --version 2>/dev/null \
		|| echo "BROKEN - native binding missing for $$(uname -m); re-run 'make install'"
	@printf 'hooks   '
	@h=$$(git config core.hooksPath 2>/dev/null); \
		if [ "$$h" = ".githooks" ]; then echo "enabled (.githooks)"; \
		else echo "NOT enabled - run 'make hooks'"; fi

##@ Running

# `make dev` runs the app through scripts/dev-run.sh, which signs it with the
# local "PewterDesk Dev" certificate when there is one (`make dev-cert`), so
# macOS keychain permissions survive rebuilds.
DEV_RUNNER := $(CURDIR)/scripts/dev-run.sh

.PHONY: dev
dev: ## Run the desktop app in a native window (Tauri; needs Rust)
	$(CARGO) build -p pewterdesk-daemon
	CARGO_TARGET_X86_64_APPLE_DARWIN_RUNNER=$(DEV_RUNNER) \
	CARGO_TARGET_AARCH64_APPLE_DARWIN_RUNNER=$(DEV_RUNNER) \
	$(PNPM) --filter $(DESKTOP_PKG) run tauri dev

.PHONY: daemon
daemon: ## Build pd and pdd (release), signed with the dev certificate when there is one
	$(CARGO) build --release -p pewterdesk-daemon -p pewterdesk-cli
	@if [ "$$(uname)" = "Darwin" ] && security find-identity -p codesigning 2>/dev/null | grep -q '"PewterDesk Dev"'; then \
		codesign --force --sign "PewterDesk Dev" --identifier app.pewterdesk.pdd target/release/pdd && \
		codesign --force --sign "PewterDesk Dev" --identifier app.pewterdesk.pd target/release/pd; \
	fi
	@echo "built target/release/pd and target/release/pdd - run 'target/release/pd daemon install'"

.PHONY: dev-cert
dev-cert: ## macOS: create the local signing certificate that stops dev keychain prompts
	./scripts/dev-cert.sh

.PHONY: dev-ui
dev-ui: ## Run the desktop frontend in a browser only (no Rust, port 1420)
	$(PNPM) --filter $(DESKTOP_PKG) run dev

.PHONY: wasm
wasm: ## Build the venue adapters as WebAssembly, for the web terminal
	scripts/build-wasm.sh

.PHONY: dev-terminal
dev-terminal: wasm ## Run the web terminal (apps/terminal, port 5180)
	$(PNPM) --filter @pewterdesk/terminal run dev

.PHONY: extension
extension: wasm ## Build the Chrome extension into apps/extension/dist (load it unpacked)
	$(PNPM) --filter @pewterdesk/extension run package

.PHONY: dev-extension
dev-extension: wasm ## Rebuild the Chrome extension's pages on change (the content script: make extension)
	$(PNPM) --filter @pewterdesk/extension run dev

.PHONY: dev-web
dev-web: ## Run the landing site (apps/web), which links to the web terminal
	$(PNPM) --filter $(WEB_PKG) run dev

.PHONY: stop
stop: ## Kill a stray Vite dev server holding port 1420
	@pid=$$(lsof -nP -iTCP:$(DEV_PORT) -sTCP:LISTEN -t 2>/dev/null); \
		if [ -n "$$pid" ]; then kill $$pid && echo "stopped pid $$pid on :$(DEV_PORT)"; \
		else echo "nothing listening on :$(DEV_PORT)"; fi

##@ Checks

.PHONY: check
check: lint typecheck test build ## Run everything CI runs, in CI's order
	@echo "all checks passed"

# ci.yml has no cargo steps, so CI currently cannot catch a broken Rust build.
# Until it does, this is the target to run before pushing anything touching
# src-tauri.
.PHONY: check-all
check-all: check rust-fmt-check rust-clippy rust-test ## check + the Rust side that CI does not cover
	@echo "all checks passed (JS + Rust)"

.PHONY: lint
lint: ## Lint every package
	$(PNPM) run lint

.PHONY: typecheck
typecheck: ## Typecheck every package
	$(PNPM) run typecheck

.PHONY: test
test: ## Run unit tests
	$(PNPM) run test

.PHONY: build
build: ## Build every package (tsc + vite)
	$(PNPM) run build

##@ Rust (Cargo workspace: crates/* + apps/desktop/src-tauri)

.PHONY: rust-check
rust-check: ## cargo check the whole Rust workspace
	$(CARGO) check --workspace

.PHONY: rust-clippy
rust-clippy: ## Lint the Rust side, warnings as errors
	$(CARGO) clippy --workspace --all-targets -- -D warnings

.PHONY: rust-fmt
rust-fmt: ## Format the Rust side in place
	$(CARGO) fmt --all

.PHONY: rust-fmt-check
rust-fmt-check: ## Fail if the Rust side is unformatted
	$(CARGO) fmt --all -- --check

# Running the tests is also what regenerates the TS bindings (ts-rs), so this
# fails if the committed packages/core/src/generated is stale.
.PHONY: rust-test
rust-test: ## Run Rust tests and check the generated TS types are committed
	$(CARGO) test --workspace
	@git diff --exit-code --stat -- packages/core/src/generated \
		|| (echo "generated TS types changed - commit packages/core/src/generated" && exit 1)

# Run one at a time: in parallel they trip the venues' rate limits.
.PHONY: rust-live
rust-live: ## Run the read-only venue mainnet and top traders tests (needs the network)
	$(CARGO) test -p pewterdesk-exchange-hyperliquid -- --ignored --test-threads=1
	$(CARGO) test -p pewterdesk-exchange-aster -- --ignored --test-threads=1
	$(CARGO) test -p pewterdesk-exchange-bybit -- --ignored --test-threads=1
	$(CARGO) test -p pewterdesk-exchange-binance -- --ignored --test-threads=1
	$(CARGO) test -p pewterdesk-exchange-blofin -- --ignored --test-threads=1
	$(CARGO) test -p pewterdesk-traders -- --ignored --test-threads=1

.PHONY: rust-bindings
rust-bindings: ## Regenerate packages/core/src/generated from crates/core, protocol and strategy
	$(CARGO) test -p pewterdesk-core -p pewterdesk-protocol -p pewterdesk-strategy

##@ Packaging

.PHONY: bundle
bundle: ## Build a distributable desktop app (.app/.dmg on macOS) - slow, release profile
	$(PNPM) --filter $(DESKTOP_PKG) run tauri build

##@ Android (tablet)

# Where the Android SDK, its NDK and a JDK 17 are; set any of them to override.
ANDROID_HOME ?= $(HOME)/Library/Android/sdk
NDK_HOME     ?= $(lastword $(sort $(wildcard $(ANDROID_HOME)/ndk/*)))
JAVA_HOME    ?= $(or $(shell /usr/libexec/java_home -v 17 2>/dev/null),$(lastword $(wildcard $(HOME)/.local/jdk/jdk-17*/Contents/Home)))
ANDROID_ENV  := ANDROID_HOME="$(ANDROID_HOME)" NDK_HOME="$(NDK_HOME)" JAVA_HOME="$(JAVA_HOME)"

.PHONY: android-init
android-init: ## Android: generate the Gradle project (once; src-tauri/gen/android)
	$(ANDROID_ENV) $(PNPM) --filter $(DESKTOP_PKG) run tauri android init

.PHONY: android-dev
android-dev: ## Android: run on the tablet plugged in over USB (debugging on), live-reloading
	$(ANDROID_ENV) $(PNPM) --filter $(DESKTOP_PKG) run tauri android dev

.PHONY: android-apk
android-apk: ## Android: a debug-signed APK for the tablet (arm64), to install with adb
	$(ANDROID_ENV) $(PNPM) --filter $(DESKTOP_PKG) run tauri android build --debug --apk --target aarch64

.PHONY: android-release
android-release: ## Android: a release APK for the tablet (arm64), signed by gen/android/keystore.properties
	$(ANDROID_ENV) $(PNPM) --filter $(DESKTOP_PKG) run tauri android build --apk --target aarch64

.PHONY: icons
icons: ## Regenerate every icon size from the source PNG
	$(PNPM) --filter $(DESKTOP_PKG) run tauri icon $(ICON_SRC)
	@# tauri icon has no desktop-only flag; drop the mobile sets we don't ship
	rm -rf $(SRC_TAURI)/icons/android $(SRC_TAURI)/icons/ios

##@ Git hooks

.PHONY: hooks
hooks: ## Enable the repo's git hooks
	$(PNPM) run hooks:install

.PHONY: hooks-off
hooks-off: ## Disable the repo's git hooks
	$(PNPM) run hooks:uninstall

##@ Cleaning

.PHONY: clean
clean: ## Remove JS/TS build output (dist/, *.tsbuildinfo)
	rm -rf apps/web/dist apps/desktop/dist
	rm -rf packages/core/dist packages/ui/dist
	find . -name '*.tsbuildinfo' -not -path './node_modules/*' -not -path '*/node_modules/*' -delete

.PHONY: clean-rust
clean-rust: ## Remove the Rust build cache (forces a full recompile next run)
	$(CARGO) clean

.PHONY: distclean
distclean: clean clean-rust ## Everything clean removes, plus node_modules
	rm -rf node_modules apps/*/node_modules packages/*/node_modules
	@echo "run 'make install' before building again"
