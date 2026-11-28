#!/usr/bin/env bash
# One install entry point for cloud environments (Cursor `install`).
# Checks Node 22.23.4 or newer on the 22 line (or a Node 24 line that the engines allow), then runs npm ci with
# install scripts enabled: the qa-portfolio-harness git dependency builds its dist in its prepare step.
# Prints no secrets and needs none. No Android SDK is installed here; the emulator runs only in CI.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
log() { printf 'cloud-install: %s\n' "$*"; }
fail() { printf 'cloud-install: ERROR %s\n' "$*" >&2; exit 1; }

command -v node >/dev/null 2>&1 || fail "node is not on PATH"
node_version="$(node -p 'process.versions.node')"
node -e '
  const [a, b, c] = process.versions.node.split(".").map(Number);
  const ok = (a === 22 && (b > 23 || (b === 23 && c >= 4))) || (a === 24 && (b > 22 || (b === 22 && c >= 1)));
  process.exit(ok ? 0 : 1);
' || fail "Node $node_version does not satisfy the engines range (>=22.23.4 <23 || >=24.22.1 <25)"
log "Node $node_version"

cd "$REPO_ROOT"
[ -f package-lock.json ] || fail "package-lock.json is missing"
unset npm_config_ignore_scripts NPM_CONFIG_IGNORE_SCRIPTS
log "npm ci (scripts enabled)"
npm ci --ignore-scripts=false
log "done"
