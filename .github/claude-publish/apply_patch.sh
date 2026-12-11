#!/usr/bin/env bash
# Trusted publisher, local part: validates the untrusted patch, applies it to a clean checkout of the base commit and
# commits it. Runs no code from the patch (no npm, no scripts, hooks off). Pushing and the draft PR are separate
# workflow steps that only run if this succeeds.
# Usage: apply_patch.sh <validator.py> <patch> <meta.json> <base-sha> <branch> <commit-message> <patch-sha256> <meta-sha256>
# The two SHA-256 values come from the claude job's trusted export step (job outputs), so the publisher applies exactly
# the bytes that were exported, whatever happened to artifacts in between.
set -euo pipefail
[ $# -eq 8 ] || { echo "REJECT usage"; exit 1; }
V=$1 PATCH=$2 META=$3 BASE=$4 BRANCH=$5 MSG=$6 PSHA=$7 MSHA=$8
for f in "$PATCH" "$META"; do
  [ -f "$f" ] && [ ! -L "$f" ] || { echo "REJECT $f is not a regular file"; exit 1; }
done
[[ "$PSHA" =~ ^[0-9a-f]{64}$ && "$MSHA" =~ ^[0-9a-f]{64}$ ]] || { echo "REJECT expected hashes missing or malformed"; exit 1; }
[ "$(sha256sum < "$PATCH" | cut -d' ' -f1)" = "$PSHA" ] || { echo "REJECT patch hash differs from the exported patch"; exit 1; }
[ "$(sha256sum < "$META" | cut -d' ' -f1)" = "$MSHA" ] || { echo "REJECT metadata hash differs from the exported metadata"; exit 1; }
[[ "$BRANCH" =~ ^claude/issue-[0-9]{1,7}-run-[0-9]{1,20}$ ]] || { echo "REJECT branch name $BRANCH"; exit 1; }
[ "$(git rev-parse --verify 'HEAD^{commit}')" = "$BASE" ] || { echo "REJECT checkout is not the base commit"; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "REJECT checkout is not clean"; exit 1; }
python3 -I "$V" check "$PATCH" "$META" "$BASE"
G=(git -c core.hooksPath=/dev/null -c core.fsmonitor=false -c core.autocrlf=false)
"${G[@]}" apply --check --whitespace=nowarn "$PATCH"
"${G[@]}" apply --index --whitespace=nowarn "$PATCH"
python3 -I "$V" post "$PATCH" "$PWD"
# Only paths named in the patch may have changed.
expected=$(grep -oE '^diff --git a/[^ ]+' "$PATCH" | cut -c14- | sort -u)
actual=$(git diff --cached --name-only --no-renames "$BASE" | sort -u)
[ "$expected" = "$actual" ] || { echo "REJECT changed paths differ from the patch"; exit 1; }
"${G[@]}" -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
  commit --no-verify --no-gpg-sign -q -m "$MSG"
"${G[@]}" checkout -q -b "$BRANCH"
echo "Committed $(git rev-parse --short HEAD) on $BRANCH"
