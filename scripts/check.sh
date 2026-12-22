#!/usr/bin/env bash
# Every check CI runs, in the same order. Usage: scripts/check.sh [engine|app]   (no argument: both, in parallel)
set -euo pipefail
cd "$(dirname "$0")/.."

engine() {
  cargo fmt --manifest-path engine/Cargo.toml --check
  cargo clippy --manifest-path engine/Cargo.toml --all-targets --locked -- -D warnings
  cargo test --manifest-path engine/Cargo.toml --locked --quiet
}

app() {
  npm run --silent engine:check
  node tools/check-size.mjs
  node tools/call-map.mjs --check
  npm run --silent types
  # `node --test` succeeds when it finds nothing, so look for the files first.
  compgen -G 'tests/*.test.ts' >/dev/null || { echo 'no tests found' >&2; exit 1; }
  npm test --silent
  if [ -f static/app/package.json ]; then
    npm --prefix static/app run --silent types
    npm --prefix static/app test --silent
    npm run --silent build
    npm run --silent manifest
    bash tools/verify.sh .
  fi
}

case "${1:-all}" in
  engine) engine ;;
  app) app ;;
  all)
    engine & e=$!
    app & a=$!
    rc=0; wait "$e" || rc=1; wait "$a" || rc=1
    [ "$rc" = 0 ] || { echo 'checks FAILED' >&2; exit 1; } ;;
  *) echo "usage: $0 [engine|app]" >&2; exit 2 ;;
esac
echo "checks passed: ${1:-all}"
