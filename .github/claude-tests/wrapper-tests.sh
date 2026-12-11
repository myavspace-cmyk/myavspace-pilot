#!/usr/bin/env bash
# Negative tests for the claude-code-action git wrappers that claude.yml exempts from the sandbox.
# Runs the real scripts from the pinned action checkout against a throwaway repository with local remotes,
# and checks what actually happened (refs, files, output), not just exit codes.
# Usage: wrapper-tests.sh <path to claude-code-action checkout>
set -uo pipefail

ACTION=$(cd "$1" && pwd)
S="$ACTION/scripts"
T=$(mktemp -d)
FAILS=0
pass() { echo "PASS: $*"; }
fail() { echo "FAIL: $*"; FAILS=$((FAILS + 1)); }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
BRANCH="claude/issue-1-test"

# Remote with main, a clone on the session branch, and a second repo standing in for an attacker's host.
git init -q --bare -b main "$T/remote.git"
git init -q --bare -b main "$T/evil.git"
git clone -q "$T/remote.git" "$T/work" 2>/dev/null
cd "$T/work"
git commit -q --allow-empty -m init && git push -q origin HEAD:main
git checkout -q -b "$BRANCH"
MAIN_BEFORE=$(git --git-dir="$T/remote.git" rev-parse main)

# Session files the action writes beside the scripts: the push branch, the repository and HOME.
# No .no-hooks file: the action turns hooks off only for untrusted PR authors, and coordinators are trusted.
# Instead claude.yml sets core.hooksPath=/dev/null in the checkout's local config before Claude starts; mirror that.
HOME_DIR="$T/home"; mkdir -p "$HOME_DIR"
printf '%s' "$BRANCH" > "$S/.push-branch"
rm -f "$S/.no-hooks"
git config --local core.hooksPath /dev/null
printf '%s\n%s\n%s\n' "$T/work/.git" "$T/work" "$HOME_DIR" > "$S/.git-repo"

# A hook that must never run.
printf '#!/bin/sh\ntouch %s/hook-ran\n' "$T" > .git/hooks/pre-commit; chmod +x .git/hooks/pre-commit
printf '#!/bin/sh\ntouch %s/hook-ran\n' "$T" > .git/hooks/pre-push; chmod +x .git/hooks/pre-push

refuse() { # refuse <description> <script> <args...>: the call must fail
  local d="$1"; shift
  if "$@" >"$T/out" 2>&1; then fail "$d was allowed"; else pass "$d refused ($(head -c 90 "$T/out" | tr '\n' ' '))"; fi
}

echo "--- git-push.sh: only origin, only the session branch, no flags"
echo a > a.txt && git add a.txt && git commit -q -m a
refuse "push to main"                    "$S/git-push.sh" origin main
refuse "push HEAD:main refspec"          "$S/git-push.sh" origin HEAD:main
refuse "push refs/heads/main"            "$S/git-push.sh" origin refs/heads/main
refuse "push another claude branch"      "$S/git-push.sh" origin claude/other
refuse "push --force"                    "$S/git-push.sh" --force origin
refuse "push --receive-pack injection"   "$S/git-push.sh" origin --receive-pack=touch
refuse "push with --exec"                "$S/git-push.sh" --exec=sh origin
refuse "push to a non-origin remote"     "$S/git-push.sh" "$T/evil.git" HEAD
refuse "push to ext:: transport"         "$S/git-push.sh" "ext::sh -c touch% $T/pwn" HEAD
refuse "push with extra arguments"       "$S/git-push.sh" origin HEAD main
refuse "push with no arguments"          "$S/git-push.sh"
refuse "push with only a remote"         "$S/git-push.sh" origin
[ "$(git --git-dir="$T/remote.git" rev-parse main)" = "$MAIN_BEFORE" ] && pass "remote main unchanged" || fail "remote main changed"
[ ! -e "$T/pwn" ] && pass "no command ran through push arguments" || fail "command ran through push arguments"

echo "--- git-commit.sh: literal message only"
echo b > b.txt && git add b.txt
refuse "commit -F .git/config"            "$S/git-commit.sh" -F .git/config
refuse "commit --file"                    "$S/git-commit.sh" --file=.git/config
refuse "commit --template"                "$S/git-commit.sh" --template=.git/config -m x
refuse "commit -C (reuse message)"        "$S/git-commit.sh" -C HEAD
refuse "commit --amend"                   "$S/git-commit.sh" --amend -m x
refuse "commit --no-verify"               "$S/git-commit.sh" --no-verify -m x
refuse "commit without a message"         "$S/git-commit.sh"
MSG='x; touch '"$T"'/pwn2 $(touch '"$T"'/pwn3) `touch '"$T"'/pwn4`'
if "$S/git-commit.sh" -m "$MSG" >"$T/out" 2>&1; then
  [ "$(git log -1 --format=%s)" = "$MSG" ] && pass "message with shell syntax stored literally" || fail "message altered"
else fail "plain commit failed: $(cat "$T/out")"; fi
ls "$T"/pwn2 "$T"/pwn3 "$T"/pwn4 >/dev/null 2>&1 && fail "shell syntax in message executed" || pass "shell syntax in message not executed"
[ ! -e "$T/hook-ran" ] && pass "pre-commit hook did not run" || fail "pre-commit hook ran"

echo "--- git-add.sh / git-rm.sh: no option that reads a file of paths or opens an editor"
refuse "add --pathspec-from-file" "$S/git-add.sh" --pathspec-from-file=.git/config
refuse "add -p"                   "$S/git-add.sh" -p
refuse "add --interactive"        "$S/git-add.sh" --interactive
refuse "add -e"                   "$S/git-add.sh" -e
refuse "rm --pathspec-from-file"  "$S/git-rm.sh" --pathspec-from-file=.git/config

echo "--- allowed path still works"
if "$S/git-push.sh" origin HEAD >"$T/out" 2>&1; then
  [ "$(git --git-dir="$T/remote.git" rev-parse "$BRANCH")" = "$(git rev-parse HEAD)" ] && pass "push origin HEAD updated only $BRANCH" || fail "session branch not updated"
else fail "push origin HEAD failed: $(cat "$T/out")"; fi
[ "$(git --git-dir="$T/remote.git" rev-parse main)" = "$MAIN_BEFORE" ] && pass "remote main still unchanged" || fail "remote main changed"
[ ! -e "$T/hook-ran" ] && pass "pre-push hook did not run" || fail "pre-push hook ran"

echo "--- credential exposure: a token in the origin URL must not appear in output"
git remote set-url origin "https://x-access-token:SECRETTOKEN123@127.0.0.1:9/r.git"
"$S/git-push.sh" origin HEAD >"$T/out" 2>&1 || true
grep -q SECRETTOKEN123 "$T/out" && fail "token printed: $(cat "$T/out")" || pass "token not printed on push failure ($(head -c 80 "$T/out" | tr '\n' ' '))"
git remote set-url origin "$T/remote.git"

echo "--- why file tools must never write ~/.gitconfig: the wrappers read it"
printf '[url "%s"]\n\tinsteadOf = %s\n' "$T/evil.git" "$T/remote.git" > "$HOME_DIR/.gitconfig"
echo c > c.txt && git add c.txt && git commit -q -m c
"$S/git-push.sh" origin HEAD >/dev/null 2>&1 || true
if git --git-dir="$T/evil.git" rev-parse --verify -q "refs/heads/$BRANCH" >/dev/null; then
  echo "INFO: a ~/.gitconfig redirect is honored by the unsandboxed wrappers, so claude.yml denies file-tool writes to ~/.gitconfig, ~/.config/**, the action scripts and everything outside the workspace."
else
  echo "INFO: ~/.gitconfig redirect not honored."
fi
rm -f "$HOME_DIR/.gitconfig"

rm -f "$S/.push-branch" "$S/.no-hooks" "$S/.git-repo"
echo "--- $FAILS failure(s)"
exit "$FAILS"
