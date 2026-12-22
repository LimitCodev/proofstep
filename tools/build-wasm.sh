#!/usr/bin/env bash
# Builds engine.wasm in a fixed container, so anyone gets the same bytes and CI can compare them with the committed ones.
# Usage: tools/build-wasm.sh   (podman or docker)
set -euo pipefail
cd "$(dirname "$0")/.."
runner=$(command -v podman || command -v docker)
version=$(sed -n 's/^channel = "\(.*\)"/\1/p' engine/rust-toolchain.toml)
mkdir -p engine/target/repro
"$runner" run --rm \
  -v "$PWD/engine/Cargo.toml:/w/Cargo.toml:ro" -v "$PWD/engine/Cargo.lock:/w/Cargo.lock:ro" \
  -v "$PWD/engine/src:/w/src:ro" -v "$PWD/engine/target/repro:/out" \
  -w /w "docker.io/library/rust:${version}-slim" sh -euc '
    rustup target add wasm32-unknown-unknown >/dev/null 2>&1
    export CARGO_TARGET_DIR=/tmp/t RUSTFLAGS="--remap-path-prefix=/usr/local/cargo/registry/src=/deps"
    cargo build --release --locked --lib --target wasm32-unknown-unknown --quiet
    cp /tmp/t/wasm32-unknown-unknown/release/engine.wasm /out/engine.wasm
    chmod 644 /out/engine.wasm'
echo "engine/target/repro/engine.wasm $(sha256sum engine/target/repro/engine.wasm | cut -c1-64)"
