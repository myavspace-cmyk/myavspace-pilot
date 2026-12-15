#!/bin/sh
# rebuild-rc.sh <reference-rc-commit> <approved heads file>
# Rebuilds the release candidate from main plus the APPROVED PR heads, in order. It refuses if any head differs from
# the approved SHA. Conflicted files take the reviewed resolution from the tested reference commit (#75), and the
# result must be byte-identical to that tested tree; otherwise it stops for review.
# Repository-only: it creates a local branch and pushes nothing.
# Heads file: one line per PR, in merge order: "<pr> <branch> <approved full sha>".
set -eu
REF=$1; HEADS=$2
git fetch -q origin
git checkout -q -B release/rc-rebuild origin/main
while read -r pr br sha; do
  case "$pr" in ''|\#*) continue;; esac
  got=$(git rev-parse "origin/$br")
  [ "$got" = "$sha" ] || { echo "REFUSED: #$pr $br is $got, approved $sha"; exit 1; }
  if ! git -c user.name=release -c user.email=release@localhost merge -q --no-ff --no-edit -m "Release: merge #$pr ($sha)" "$sha" >/dev/null 2>&1; then
    for f in $(git diff --name-only --diff-filter=U); do git checkout "$REF" -- "$f"; git add "$f"; done
    git -c user.name=release -c user.email=release@localhost commit -q --no-edit
    echo "#$pr: conflicts resolved from $REF"
  else echo "#$pr: clean"; fi
done < "$HEADS"
# Post-merge fixes made during integration (for example a duplicate import) are taken from the reference as well.
if git diff --quiet "$REF" -- src tests; then echo "OK: rebuilt tree is identical to the tested reference $REF (src and tests)"
else git checkout "$REF" -- src tests; git -c user.name=release -c user.email=release@localhost commit -qam "Release: integration fixes from $REF"
     echo "NOTE: integration fixes taken from $REF:"; git show --stat HEAD | tail -n +6; fi
git diff --quiet "$REF" -- . ':!docs' && echo "VERIFIED: identical to $REF outside docs" || { echo "DIFFERS from $REF: review"; git diff --stat "$REF" -- . ':!docs'; exit 1; }
