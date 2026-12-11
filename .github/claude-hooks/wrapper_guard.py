#!/usr/bin/env python3
"""PreToolUse guard for Bash calls that use the claude-code-action git wrappers.

Why: the wrappers live under /home/runner/work/_actions/..., which the sandbox hides from sandboxed commands
(permissions.blockReadsOutsideWorkingDirectories). They only work when sandbox.excludedCommands takes the call out of
the sandbox, and Claude Code keeps a call sandboxed when it has a cd, chaining, a redirect, a substitution, a subshell,
a variable, a newline and other shapes. A wrapper call in any of those shapes fails with "No such file or directory"
(exit 127), as in run 48779889299.

What it does: a Bash call that mentions a wrapper must be exactly one wrapper invocation by its full pinned path, with
plain arguments, so it matches its "<path> *" excludedCommands entry. Anything else that mentions a wrapper is blocked
(exit 2) with a message telling Claude the accepted form. Calls that don't mention a wrapper are not judged here.
The guard never approves anything: silence means the normal permission flow and sandbox decide.
Every Bash call is appended to a log (command text and decision only) for the run report.

Usage (from settings.json): python3 wrapper_guard.py <wrapper-dir> [<log-file>]
"""
import json
import os
import re
import sys

WRAPPERS = ("git-add.sh", "git-commit.sh", "git-push.sh", "git-rm.sh")
# Characters that make Claude Code keep a call sandboxed or that the shell would interpret:
# chaining/pipes ; & |, redirects < >, substitution/variables $ `, subshells ( ), braces { }, globs/history * ? [ ] ! ~,
# comments #, escapes \, and any newline or control character.
FORBIDDEN = re.compile(r"[;&|<>$`(){}*?\[\]!~#\\\x00-\x1f\x7f]")
ARG = r"(?:'[^']*'|\"[^\"]*\"|[^\s'\"]+)"


def decide(command: str, wrapper_dir: str):
    """Return (ok, reason). ok=None means 'not a wrapper call, no opinion'."""
    wrapper_dir = wrapper_dir.rstrip("/")
    names = "|".join(re.escape(n) for n in WRAPPERS)
    mentions = re.search(r"(?:^|[^\w.-])(?:" + names + r")(?:[^\w.-]|$)", command) or "claude-code-action" in command
    if not mentions:
        return None, ""
    accepted = (
        "Call one wrapper per Bash call, by its full path, with plain arguments and nothing else: "
        f"{wrapper_dir}/git-add.sh <files> | {wrapper_dir}/git-commit.sh -m \"<one-line message>\" | "
        f"{wrapper_dir}/git-push.sh origin HEAD | {wrapper_dir}/git-rm.sh <files>. "
        "No cd, &&, ;, |, redirects (including 2>&1), $(...), variables, newlines or quotes spanning lines; "
        "those keep the call inside the sandbox, where the wrapper path is not visible."
    )
    text = command.strip()
    if FORBIDDEN.search(text):
        return False, "Blocked: this wrapper call has a shell feature that keeps it sandboxed. " + accepted
    m = re.fullmatch(re.escape(wrapper_dir) + r"/(" + names + r")((?:\s+" + ARG + r")*)", text)
    if not m:
        return False, "Blocked: wrappers must be called alone, by their full pinned path. " + accepted
    return True, m.group(1)


def main():
    wrapper_dir = sys.argv[1] if len(sys.argv) > 1 else ""
    log = sys.argv[2] if len(sys.argv) > 2 else ""
    try:
        data = json.load(sys.stdin)
    except Exception:
        return 0
    if data.get("tool_name") != "Bash":
        return 0
    command = str((data.get("tool_input") or {}).get("command", ""))
    ok, reason = decide(command, wrapper_dir) if wrapper_dir else (False, "Blocked: guard has no wrapper directory.")
    if log:
        try:
            os.makedirs(os.path.dirname(log), exist_ok=True)
            with open(log, "a", encoding="utf-8") as f:
                state = "not-a-wrapper" if ok is None else ("wrapper-ok" if ok else "BLOCKED")
                f.write(json.dumps({"decision": state, "command": command}) + "\n")
        except OSError:
            pass
    if ok is False:
        print(reason, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
