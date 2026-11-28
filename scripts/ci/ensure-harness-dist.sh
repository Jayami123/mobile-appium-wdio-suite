#!/usr/bin/env bash
# Confirms the harness dist exists after npm ci. In the check job the harness prepare step did not run (run 46187599995),
# so the harness types and the harness:up script could not load. When dist is missing, run the package's own build
# through npm (npm rebuild runs its prepare script) and confirm again. Fails if dist is still missing.
set -uo pipefail
DIST="node_modules/qa-portfolio-harness/dist/index.js"
if [ -f "$DIST" ]; then
  echo "ensure-harness-dist: harness dist present"
  exit 0
fi
echo "ensure-harness-dist: harness dist missing; listing the package root"
ls -la node_modules/qa-portfolio-harness | head -30
npm rebuild qa-portfolio-harness --loglevel=verbose 2>&1 | tail -20
if [ -f "$DIST" ]; then
  echo "ensure-harness-dist: harness dist built by npm rebuild"
  exit 0
fi
echo "ensure-harness-dist: harness dist still missing after npm rebuild" >&2
exit 1
