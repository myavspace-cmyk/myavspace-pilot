#!/usr/bin/env python3
"""PreToolUse guard for Bash calls that use the claude-code-action git wrappers.

Why: the wrappers live under /home/runner/work/_actions/..., which the sandbox hides from sandboxed commands
(permissions.blockReadsOutsideWorkingDirectories). They only work when sandbox.excludedCommands takes the call out of
the sandbox, and Claude Code keeps a call sandboxed when it has a cd, chaining, a redirect, a substitution, a subshell,
a variable, a newline and other shapes. A wrapper call in any of those shapes fails with "No such file or directory"
(exit 127), as in run 48779889299.

Rules:
- Input must be a JSON object with tool_name "Bash" and a string tool_input.command (the hook is registered for Bash
  only). Anything else is rejected with exit 2 (fail closed).
- The command is validated exactly as received: no stripping or normalising.
- A call that mentions a wrapper must be exactly one wrapper invocation by its full pinned path, with plain printable
  ASCII arguments, so it matches its "<path> *" excludedCommands entry. Otherwise exit 2 with the accepted form.
- Calls that don't mention a wrapper get no decision (exit 0, no output): the normal permission flow and sandbox
  decide. The guard never approves anything.
- The log holds structured metadata only (decision, allowlisted wrapper name, reason code, shape flags, argument
  count). No command text or argument contents are written or printed.

Usage (from settings.json): python3 wrapper_guard.py <wrapper-dir> [<log-file>]
"""
import json
import os
import re
import sys

WRAPPERS = ("git-add.sh", "git-commit.sh", "git-push.sh", "git-rm.sh")
NAMES = "|".join(re.escape(n) for n in WRAPPERS)
# Shell features that keep a call sandboxed or that the shell would interpret.
SHELL_META = re.compile(r"[;&|<>$`(){}*?\[\]!~#\\]")
ARG = r"(?:'[^']*'|\"[^\"]*\"|[^ '\"]+)"

SHAPE_CHECKS = {
    "cd": re.compile(r"(?:^|[\s;&|(])(?:cd|pushd|popd)(?:\s|$)"),
    "chain": re.compile(r"&&|\|\||;"),
    "pipe": re.compile(r"(?<!\|)\|(?!\|)"),
    "redirect": re.compile(r"[<>]"),
    "substitution": re.compile(r"\$\(|`"),
    "variable": re.compile(r"\$"),
    "subshell": re.compile(r"[(){}]"),
    "newline": re.compile(r"[\r\n]"),
    "control": re.compile(r"[\x00-\x09\x0b\x0c\x0e-\x1f\x7f]"),
    "non_ascii": re.compile(r"[^\x00-\x7f]"),
    "edge_whitespace": re.compile(r"^\s|\s$"),
}

ACCEPTED = ("Call one wrapper per Bash call, by its full path, with plain arguments and nothing else: "
            "{w}/git-add.sh <files> | {w}/git-commit.sh -m \"<one-line ASCII message>\" | "
            "{w}/git-push.sh origin HEAD | {w}/git-rm.sh <files>. No cd, &&, ;, |, redirects (including 2>&1), "
            "$(...), variables, newlines, tabs, leading or trailing spaces, or non-ASCII characters; "
            "those keep the call inside the sandbox, where the wrapper path is not visible.")


def shape(command):
    return {k: bool(r.search(command)) for k, r in SHAPE_CHECKS.items()}


def decide(command, wrapper_dir):
    """Return a structured result: decision (not-a-wrapper | wrapper-ok | BLOCKED), wrapper, reason, shape, arg_count."""
    wrapper_dir = wrapper_dir.rstrip("/")
    named = re.search(r"(?:^|[^\w.-])(" + NAMES + r")(?:[^\w.-]|$)", command)
    wrapper = named.group(1) if named else None
    if not named and "claude-code-action" not in command:
        return {"decision": "not-a-wrapper", "wrapper": None, "reason": "no_wrapper", "shape": None, "arg_count": None}
    s = shape(command)
    flagged = [k for k, v in s.items() if v]
    if flagged:
        return {"decision": "BLOCKED", "wrapper": wrapper, "reason": "shape:" + flagged[0], "shape": s, "arg_count": None}
    if SHELL_META.search(command):
        return {"decision": "BLOCKED", "wrapper": wrapper, "reason": "shell_metacharacter", "shape": s, "arg_count": None}
    m = re.fullmatch(re.escape(wrapper_dir) + r"/(" + NAMES + r")((?: +" + ARG + r")*)", command)
    if not m:
        return {"decision": "BLOCKED", "wrapper": wrapper, "reason": "not_exact_pinned_call", "shape": s, "arg_count": None}
    args = re.findall(ARG, m.group(2))
    return {"decision": "wrapper-ok", "wrapper": m.group(1), "reason": "exact_pinned_call", "shape": s, "arg_count": len(args)}


def write_log(log, result):
    if not log:
        return
    try:
        os.makedirs(os.path.dirname(log), exist_ok=True)
        with open(log, "a", encoding="utf-8") as f:
            f.write(json.dumps(result, sort_keys=True) + "\n")
    except OSError:
        pass


def reject(log, reason, wrapper_dir, wrapper=None, shp=None):
    write_log(log, {"decision": "BLOCKED", "wrapper": wrapper, "reason": reason, "shape": shp, "arg_count": None})
    print(f"Blocked ({reason}). " + ACCEPTED.format(w=wrapper_dir.rstrip("/") or "<wrapper-dir>"), file=sys.stderr)
    return 2


def main():
    wrapper_dir = sys.argv[1] if len(sys.argv) > 1 else ""
    log = sys.argv[2] if len(sys.argv) > 2 else ""
    if not wrapper_dir.startswith("/"):
        return reject(log, "config:no_wrapper_dir", wrapper_dir)
    raw = sys.stdin.read()
    try:
        data = json.loads(raw)
    except ValueError:
        return reject(log, "input:malformed_json", wrapper_dir)
    if not isinstance(data, dict) or data.get("tool_name") != "Bash":
        return reject(log, "input:not_bash_event", wrapper_dir)
    tool_input = data.get("tool_input")
    if not isinstance(tool_input, dict) or not isinstance(tool_input.get("command"), str):
        return reject(log, "input:missing_command", wrapper_dir)
    result = decide(tool_input["command"], wrapper_dir)
    write_log(log, result)
    if result["decision"] == "BLOCKED":
        print(f"Blocked ({result['reason']}). " + ACCEPTED.format(w=wrapper_dir.rstrip("/")), file=sys.stderr)
        return 2
    return 0


def run():
    try:
        return main()
    except BaseException:  # any crash fails closed: exit 1 would let the call continue
        print("Blocked (guard:internal_error). The wrapper call guard failed, so the call is refused.", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(run())
