#!/bin/bash
# Root-cause reproduction for runs 48779889299 / 48827975826 (exit 127 from the action's git wrappers).
# Uses the settings and tool lists from a claude.yml that still has the wrapper exclusions (main at 640e052), runs
# the installed Claude Code CLI against a scripted mock API (no credentials, no network, no cost), and records with
# a logging bwrap stand-in which calls Claude Code routes into isolation.
# Usage: root-cause.sh <old-claude.yml> <port>
set -u
OLD=$1; PORT=$2
T=$(cd "$(dirname "$0")" && pwd)
W=/home/runner/work/_actions/anthropics/claude-code-action/d305b0f28abc435c6c13fb5a49abec683fbfc74f/scripts
OUT=${REPRO_OUT:-/tmp/claude-repro}; mkdir -p "$OUT"
cat > "$OUT/script-old.json" <<J
["$W/git-add.sh README.md", "git status", "cd . && $W/git-push.sh origin HEAD", "pwd"]
J
TMP=$(mktemp -d); mkdir -p "$TMP/.github/workflows" "$TMP/.github/claude-publish"
cp "$OLD" "$TMP/.github/workflows/claude.yml"; cp "$T/../../claude-publish/export_patch.sh" "$TMP/.github/claude-publish/"
# 640e052 installs a PreToolUse guard from runner temp; install it if the old checkout has it.
G=$(dirname "$OLD")/../claude-hooks/wrapper_guard.py
if [ -f "$G" ]; then mkdir -p /home/runner/work/_temp/claude-guard; install -m 0444 "$G" /home/runner/work/_temp/claude-guard/wrapper_guard.py; fi
"$T/run2.sh" A-scrub-on  "$TMP" "$OUT/script-old.json" "$PORT" >/dev/null
"$T/run2.sh" E-scrub-off "$TMP" "$OUT/script-old.json" "$((PORT+1))" CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=0 >/dev/null
python3 "$T/summarize.py" "$OUT/A-scrub-on"
python3 "$T/summarize.py" "$OUT/E-scrub-off"
