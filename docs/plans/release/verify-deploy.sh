#!/bin/sh
# verify-deploy.sh <tested-rc-commit> <release-merge-commit-on-main> <deployed-commit-sha>
# After the release merge and the Vercel production deploy: proves the deployed code is exactly the tested release candidate.
#   1. the merge commit's tree equals the tested #75 tree (outside docs);
#   2. Vercel's production deployment was built from that merge commit (its git commit SHA, from the Vercel
#      deployment details or `vercel inspect`).
# Read-only. Exits non-zero on any mismatch.
set -eu
RC=$1; MERGE=$2; DEPLOYED=$3
git fetch -q origin
[ "$(git rev-parse "$MERGE")" = "$(git rev-parse origin/main)" ] || echo "NOTE: $MERGE is not the current tip of main"
if git diff --quiet "$RC" "$MERGE" -- . ':!docs'; then echo "OK   merge tree == tested RC tree (outside docs)"
else echo "FAIL merge tree differs from tested RC:"; git diff --stat "$RC" "$MERGE" -- . ':!docs'; exit 1; fi
[ "$(git rev-parse "$DEPLOYED")" = "$(git rev-parse "$MERGE")" ] && echo "OK   deployed commit == release merge commit" \
  || { echo "FAIL deployed $DEPLOYED is not the release merge $MERGE"; exit 1; }
echo "VERIFIED: production runs exactly the tested release candidate."
