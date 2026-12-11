#!/usr/bin/env bash
# Exports the changes Claude made in the working tree as an untrusted patch, without running anything Claude wrote.
# Copied to runner temp before Claude starts, so Claude cannot change it.
# Usage: export_patch.sh <output-dir> <base-sha>
# Writes <output-dir>/claude.patch and <output-dir>/meta.json. Exit 0 = exported, 3 = no changes, anything else = failed.
# Messages go to stdout/stderr only (no file contents), so the workflow can show them as diagnostics.
set -euo pipefail
out=$1
base=$2
[[ "$base" =~ ^[0-9a-f]{40}$ ]] || { echo "base SHA is not a full commit SHA"; exit 1; }
[ "$(git rev-parse --verify 'HEAD^{commit}')" = "$base" ] || { echo "HEAD moved during the session; refusing"; exit 1; }
# Git only runs filter and diff drivers that repository config names; Claude cannot write .git, but check anyway.
if git config --local --get-regexp '^(filter|diff|merge)\.' >/dev/null 2>&1; then
  echo "repository config defines filter, diff or merge drivers; refusing"; exit 1
fi
G=(git -c core.hooksPath=/dev/null -c core.fsmonitor=false -c core.autocrlf=false -c core.quotePath=true
   -c diff.noprefix=false -c diff.mnemonicPrefix=false -c diff.relative=false -c diff.external= -c color.ui=false)
# Stage everything git does not ignore, then make sure the collaboration-rules copy is never part of the patch.
# (Run 48859213585: naming .claude-rules in an exclude pathspec fails when the runner also lists it in
# .git/info/exclude, because git refuses to add a path that is ignored. Unstaging after the add works either way.)
"${G[@]}" add -A -- .
"${G[@]}" rm -r -q --cached --ignore-unmatch -- .claude-rules
"${G[@]}" diff --cached --binary --no-color --no-ext-diff --no-textconv --no-renames --full-index -U3 "$base" -- > "$out/claude.patch"
printf '{"base_sha": "%s"}\n' "$base" > "$out/meta.json"
if [ ! -s "$out/claude.patch" ]; then echo "No changes."; exit 3; fi
echo "Exported $(wc -c < "$out/claude.patch") bytes for $(grep -c '^diff --git ' "$out/claude.patch") file(s)."
