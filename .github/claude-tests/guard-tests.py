#!/usr/bin/env python3
"""Regression tests for the wrapper call guard and exact excludedCommands matching (no secrets, no model).

1. Runs the real hook (.github/claude-hooks/wrapper_guard.py) as Claude Code would: JSON on stdin, exit code + stderr.
2. Checks every call the guard lets through against the excludedCommands entries in claude.yml, using the documented
   Bash-rule matching ("<cmd> *" matches <cmd> with or without arguments; no wildcard = exact), and checks that the
   call has none of the shapes the docs say stay sandboxed even when they match.
3. Checks claude.yml wiring: the hook is registered, its wrapper directory equals the excludedCommands directory, and
   the preflight pins the same files.
Usage: guard-tests.py <repo root>
"""
import json
import subprocess
import sys
from pathlib import Path

import yaml

root = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
wf = yaml.safe_load((root / ".github/workflows/claude.yml").read_text())
steps = wf["jobs"]["claude"]["steps"]
action = next(s for s in steps if str(s.get("uses", "")).startswith("anthropics/claude-code-action"))
sha = action["uses"].split("@")[1].split()[0]
settings = json.loads(action["with"]["settings"])
W = f"/home/runner/work/_actions/anthropics/claude-code-action/{sha}/scripts"
GUARD = root / ".github/claude-hooks/wrapper_guard.py"
fails = 0


def check(cond, msg):
    global fails
    print(("PASS: " if cond else "FAIL: ") + msg)
    fails += 0 if cond else 1


def guard(cmd, tool="Bash"):
    p = subprocess.run([sys.executable, str(GUARD), W], input=json.dumps({"tool_name": tool, "tool_input": {"command": cmd}}),
                       capture_output=True, text=True)
    return p.returncode, p.stderr


def excluded(cmd):
    """Documented matching: entries are Bash-rule patterns; 'X *' matches X or 'X <args>'; otherwise exact."""
    for e in settings["sandbox"]["excludedCommands"]:
        if e.endswith(" *"):
            base = e[:-2]
            if cmd == base or cmd.startswith(base + " "):
                return e
        elif cmd == e:
            return e
    return None


STAYS_SANDBOXED = ["cd ", "pushd", "popd", "&&", "||", ";", "|", ">", "<", "$(", "`", "(", "\n", "sudo ", "eval ", "xargs "]

# --- 1. calls the guard must let through (exit 0), each must match an excludedCommands entry exactly
allowed = [
    f"{W}/git-add.sh README.md",
    f"{W}/git-add.sh README.md src/app/page.tsx",
    f"{W}/git-add.sh -A",
    f'{W}/git-commit.sh -m "Add test line to README"',
    f"{W}/git-commit.sh -m 'Add test line to README'",
    f"{W}/git-push.sh origin HEAD",
    f"{W}/git-push.sh origin claude/issue-12-20261211-1211",
    f"{W}/git-push.sh",  # no-argument push: guard lets the wrapper refuse it (exactly two arguments required)
    f"{W}/git-rm.sh old.txt",
]
for c in allowed:
    code, err = guard(c)
    check(code == 0, f"guard allows {c.replace(W, '<W>')!r}")
    e = excluded(c)
    check(e is not None and e.startswith(W), f"  matches excludedCommands entry {str(e).replace(W, '<W>')!r}")
    check(not any(t in c for t in STAYS_SANDBOXED), "  has no shape that stays sandboxed")

# --- 2. shapes that would stay sandboxed (run 48779889299) or bypass the pinned path: guard must block (exit 2)
blocked = {
    "cd then wrapper": f"cd /home/runner/work/myavspace-pilot/myavspace-pilot && {W}/git-add.sh README.md",
    "two wrappers chained": f'{W}/git-add.sh README.md && {W}/git-commit.sh -m "x"',
    "semicolon chain": f"{W}/git-add.sh README.md; {W}/git-push.sh origin HEAD",
    "fd duplication 2>&1": f"{W}/git-push.sh origin HEAD 2>&1",
    "pipe": f"{W}/git-push.sh origin HEAD | tail -5",
    "redirect to file": f"{W}/git-add.sh README.md > /tmp/out",
    "command substitution in message": f'{W}/git-commit.sh -m "$(cat msg.txt)"',
    "heredoc message": f"{W}/git-commit.sh -m \"$(cat <<'EOF'\nmsg\nEOF\n)\"",
    "multi-line message": f'{W}/git-commit.sh -m "line one\nline two"',
    "escaped newline in message": f'{W}/git-commit.sh -m "msg\\n\\nCo-authored-by: x"',
    "variable as command": "W=/x; $W/git-add.sh README.md",
    "bash wrapper": f"bash {W}/git-add.sh README.md",
    "sh -c wrapper": f'sh -c "{W}/git-push.sh origin HEAD"',
    "relative wrapper path": "scripts/git-push.sh origin HEAD",
    "bare wrapper name": "git-push.sh origin HEAD",
    "other action SHA": "/home/runner/work/_actions/anthropics/claude-code-action/v1/scripts/git-push.sh origin HEAD",
    "listing the action dir": "ls /home/runner/work/_actions/anthropics/claude-code-action",
    "subshell": f"({W}/git-add.sh README.md)",
    "env assignment prefix": f"GIT_DIR=/tmp {W}/git-add.sh README.md",
    "sudo": f"sudo {W}/git-add.sh README.md",
}
for name, c in blocked.items():
    code, err = guard(c)
    check(code == 2 and "Call one wrapper per Bash call" in err, f"guard blocks {name}")

# --- 3. calls that don't involve the wrappers are left to the normal permission flow (guard silent)
for c in ["git status", "git diff --stat", "npm run build", "ls src"]:
    code, err = guard(c)
    check(code == 0 and not err, f"guard has no opinion on {c!r}")
code, err = guard("anything", tool="Edit")
check(code == 0 and not err, "guard ignores non-Bash tools")

# --- 4. wiring in claude.yml
hooks = settings.get("hooks", {}).get("PreToolUse", [])
cmds = [h["command"] for g in hooks if g.get("matcher") == "Bash" for h in g["hooks"]]
check(len(cmds) == 1 and "wrapper_guard.py" in cmds[0] and f" {W} " in cmds[0] + " ", "hook registered for Bash with the pinned wrapper directory")
wrapper_entries = sorted(e for e in settings["sandbox"]["excludedCommands"] if e.startswith("/"))
check(wrapper_entries == sorted(f"{W}/{n} *" for n in ("git-add.sh", "git-commit.sh", "git-push.sh", "git-rm.sh")),
      "excludedCommands holds exactly the four pinned wrappers")
pre = next((s for s in steps if s.get("id") == "wrappers"), None)
check(pre is not None and all(f"{n}" in pre["run"] for n in ("git-add.sh", "git-commit.sh", "git-push.sh", "git-rm.sh", "git-env.sh"))
      and sha in pre["run"], "fail-closed preflight pins the same wrapper files")
check(action.get("if") == "steps.wrappers.outcome == 'success'", "Claude starts only after the preflight passes")

print(f"--- {fails} failure(s)")
sys.exit(1 if fails else 0)
