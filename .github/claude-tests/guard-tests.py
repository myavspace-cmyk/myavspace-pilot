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


import tempfile
LOG = Path(tempfile.mkdtemp()) / "bash-calls.log"
SECRETS_IN_ARGS = ["README.md", "page.tsx", "Add test line", "claude/issue-12", "old.txt", "msg.txt", "/tmp/out", "line one"]


def run_guard(stdin_bytes, args=None):
    p = subprocess.run([sys.executable, str(GUARD)] + (args if args is not None else [W, str(LOG)]),
                       input=stdin_bytes, capture_output=True)
    return p.returncode, p.stderr.decode()


def guard(cmd, tool="Bash"):
    return run_guard(json.dumps({"tool_name": tool, "tool_input": {"command": cmd}}).encode())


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
    check(e is not None and e.startswith(W), f"  SIMULATED documented matching: matches excludedCommands entry {str(e).replace(W, '<W>')!r}")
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
    check(code == 2 and err.startswith("Blocked (") and "Call one wrapper per Bash call" in err, f"guard blocks {name} ({err[9:err.find(')')]})")

# --- 2b. original input is validated as received (no stripping): edge whitespace, control and non-ASCII characters
edge = {
    "leading space": f" {W}/git-push.sh origin HEAD",
    "trailing space": f"{W}/git-push.sh origin HEAD ",
    "trailing newline": f"{W}/git-push.sh origin HEAD\n",
    "leading newline": f"\n{W}/git-push.sh origin HEAD",
    "carriage return": f"{W}/git-push.sh origin HEAD\r",
    "tab separator": f"{W}/git-push.sh\torigin HEAD",
    "NUL byte": f"{W}/git-push.sh origin HEAD\x00",
    "vertical tab": f"{W}/git-add.sh\x0bREADME.md",
    "non-breaking space": f"{W}/git-push.sh\u00a0origin HEAD",
    "non-ASCII message": f'{W}/git-commit.sh -m "Add line \u2014 test"',
}
for name, c in edge.items():
    code, err = guard(c)
    check(code == 2 and err.startswith("Blocked (shape:"), f"guard blocks {name} ({err[9:err.find(')')]})")

# --- 2c. malformed input and schema errors fail closed with exit 2 and a reason code (never exit 1, which would let the call run)
bad_input = {
    "malformed JSON": (b"{not json", "input:malformed_json"),
    "empty input": (b"", "input:malformed_json"),
    "JSON array": (b"[]", "input:not_bash_event"),
    "non-Bash tool": (json.dumps({"tool_name": "Edit", "tool_input": {"command": "x"}}).encode(), "input:not_bash_event"),
    "missing tool_input": (json.dumps({"tool_name": "Bash"}).encode(), "input:missing_command"),
    "command not a string": (json.dumps({"tool_name": "Bash", "tool_input": {"command": ["git", "status"]}}).encode(), "input:missing_command"),
    "invalid UTF-8 in a wrapper call": (b'{"tool_name":"Bash","tool_input":{"command":"' + W.encode() + b'/git-push.sh origin \xff"}}', "shape:non_ascii"),
}
for name, (raw, reason) in bad_input.items():
    code, err = run_guard(raw)
    check(code == 2 and f"Blocked ({reason})" in err, f"{name} rejected with exit 2 and {reason} (got exit {code})")
crash = subprocess.run([sys.executable, "-c", (
    "import sys, io; sys.path.insert(0, sys.argv[1]); import wrapper_guard as g\n"
    "def boom(*a): raise RuntimeError('forced')\n"
    "g.decide = boom; sys.argv = ['g', sys.argv[2]]\n"
    "sys.stdin = io.StringIO('{\"tool_name\": \"Bash\", \"tool_input\": {\"command\": \"git status\"}}')\n"
    "sys.exit(g.run())"), str(GUARD.parent), W], capture_output=True, text=True)
check(crash.returncode == 2 and "Blocked (guard:internal_error)" in crash.stderr, f"internal crash fails closed with exit 2 (got exit {crash.returncode})")
code, err = run_guard(json.dumps({"tool_name": "Bash", "tool_input": {"command": "git status"}}).encode(), args=[])
check(code == 2 and "Blocked (config:no_wrapper_dir)" in err, "missing wrapper directory argument rejected with exit 2")

# --- 3. calls that don't involve the wrappers are left to the normal permission flow (guard silent)
for c in ["git status", "git diff --stat", "npm run build", "ls src", "python3 -c 'print(1)'\n"]:
    code, err = guard(c)
    check(code == 0 and not err, f"guard has no opinion on {c!r}")

# --- 3b. the log holds structured metadata only: no command text, paths or argument contents
lines = [json.loads(l) for l in LOG.read_text().splitlines()]
raw_log = LOG.read_text()
check(len(lines) > 40, f"log has one entry per call ({len(lines)})")
check(all(set(l) == {"decision", "wrapper", "reason", "shape", "arg_count"} for l in lines), "log entries have only decision, wrapper, reason, shape, arg_count")
check(all(l["wrapper"] in (None,) + ("git-add.sh", "git-commit.sh", "git-push.sh", "git-rm.sh") for l in lines), "wrapper field is allowlisted names only")
check("/home/runner" not in raw_log and '"command"' not in raw_log and not any(t in raw_log for t in SECRETS_IN_ARGS),
      "log contains no command text, paths or argument contents")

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

print("NOTE: excludedCommands matching above is a SIMULATION of the documented rule, not Claude Code's matcher. "
      "Authenticated positive wrapper and negative guard tests are required after the owner-approved merge, before real work.")
print(f"--- {fails} failure(s)")
sys.exit(1 if fails else 0)
