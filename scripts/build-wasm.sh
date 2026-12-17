#!/bin/sh
# Builds crates/wasm (the venue adapters for the web terminal) into
# apps/terminal/src/engine/pkg, which is build output and not committed.
#
# wasm-bindgen's tool has to be the version Cargo.lock has, so the right one
# is installed under target/tools when it isn't there yet.
set -eu
cd "$(dirname "$0")/.."

# Vercel's build machines may come without Rust.
if [ -n "${VERCEL:-}" ] && ! command -v rustup >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
  . "$HOME/.cargo/env"
fi
rustup target add wasm32-unknown-unknown

VERSION=$(awk '/^name = "wasm-bindgen"$/ { getline; gsub(/[^0-9.]/, ""); print; exit }' Cargo.lock)
BINDGEN=target/tools/bin/wasm-bindgen
if [ "$("$BINDGEN" --version 2>/dev/null || true)" != "wasm-bindgen $VERSION" ]; then
  cargo install wasm-bindgen-cli --version "$VERSION" --locked --root target/tools
fi

cargo build --locked -p pewterdesk-wasm --target wasm32-unknown-unknown --profile wasm
"$BINDGEN" --target web --out-dir apps/terminal/src/engine/pkg --out-name engine \
  target/wasm32-unknown-unknown/wasm/pewterdesk_wasm.wasm
