#!/usr/bin/env python3
"""Trusted validator for a patch produced by the Claude code-generation job.

The patch is untrusted: Claude wrote the files, and the job that exported it ran Claude. This script runs from a
checkout of the base commit (never from the patch), executes nothing from the patch, and accepts only plain text
changes to ordinary files outside protected paths.

Usage:
  validate_patch.py check  <patch> <meta.json> <expected_base_sha>   parse and check the patch and its metadata
  validate_patch.py post   <patch> <worktree>                        after `git apply`, check the files on disk

Exit 0 = accepted. Exit 1 = rejected; stderr has one line per reason, each starting with "REJECT ".
"""
import json
import os
import re
import stat
import sys

MAX_PATCH_BYTES = 1_000_000
MAX_FILES = 100
MAX_FILE_BYTES = 512 * 1024
SHA_RE = re.compile(r"^[0-9a-f]{40}$")
# Conservative path alphabet: no spaces, quotes, backslashes, control or non-ASCII characters (git quotes those).
PATH_RE = re.compile(r"^[A-Za-z0-9._@+-]+(/[A-Za-z0-9._@+-]+)*$")
# All compared case-insensitively, because macOS and Windows checkouts treat .GitHub as .github.
# A directory with one of these names is protected at ANY depth (Claude Code and many tools read nested copies).
PROTECTED_DIR_NAMES = {
    ".github", ".claude", ".claude-rules", ".husky", ".vercel", ".devcontainer", ".vscode", ".idea",
}
# Files protected at ANY depth: agent rules and instructions, agent/MCP config, package manager and build config,
# deployment config, security policy.
PROTECTED_FILE_NAMES = {
    # agent rules and instructions (rules are loaded from the protected design/ai-collaboration branch; copies or
    # nested CLAUDE.md files on main would still reach future sessions)
    "autonomy.md", "token_policy.md", "claude.md", "claude.local.md", "agents.md", "security.md",
    # agent and MCP configuration (the claude job sets enableAllProjectMcpServers, so a .mcp.json would start servers)
    ".mcp.json", ".claude.json",
    # git
    ".gitmodules", ".gitattributes",
    # package managers and build configuration
    "package.json", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml", "pnpm-workspace.yaml",
    "bun.lock", "bun.lockb", "bunfig.toml", ".npmrc", ".yarnrc", ".yarnrc.yml", ".nvmrc", ".node-version",
    "tsconfig.json",
    # deployment
    "vercel.json", "vercel.ts", "now.json", ".vercelignore",
}
PROTECTED_FILE_PREFIXES = (".env", "next.config.", "tsconfig.")
PROTECTED_PATH_PREFIXES = ("docs/ai-collaboration/",)
# Database: the owner's rule is "write a migration file and flag it for owner approval; never apply it". So the only
# database change accepted is a NEW migration file; existing migrations, rollbacks, seeds, scripts, edge functions,
# templates, tests and config under supabase/ are protected.
DB_ROOT = "supabase/"
MIGRATION_RE = re.compile(r"^supabase/migrations/[0-9]{14}_[a-z0-9_]{1,80}\.sql$")
HEADER_RE = re.compile(r"^diff --git a/(\S+) b/(\S+)$")
INDEX_RE = re.compile(r"^index [0-9a-f]{7,64}\.\.[0-9a-f]{7,64}( 100644)?$")


def path_problems(p):
    out = []
    if not PATH_RE.match(p):
        out.append(f"unsupported characters or form in path {p!r}")
        return out
    parts = p.split("/")
    low = p.lower()
    lparts = low.split("/")
    name = lparts[-1]
    if any(x in (".", "..") for x in parts):
        out.append(f"relative segment in path {p}")
    if ".git" in lparts:
        out.append(f"path inside .git: {p}")
    if any(x in PROTECTED_DIR_NAMES for x in lparts):
        out.append(f"protected directory: {p}")
    if name in PROTECTED_FILE_NAMES or (name.startswith(PROTECTED_FILE_PREFIXES) and not name.startswith(".env")):
        out.append(f"protected file: {p}")
    if name.startswith(".env"):
        out.append(f"environment file: {p}")
    if low.startswith(PROTECTED_PATH_PREFIXES):
        out.append(f"protected rules path: {p}")
    return out


def db_problems(p, kind):
    """Database paths: only a new, well-named migration file is accepted."""
    if not p.lower().startswith(DB_ROOT):
        return []
    if MIGRATION_RE.match(p) and kind == "add":
        return []
    if MIGRATION_RE.match(p):
        return [f"existing database migration may not be changed or deleted: {p}"]
    return [f"protected database file: {p}"]


def parse(patch_text):
    """Return (files, problems). files maps path -> kind (add, delete, modify)."""
    files, problems = {}, []
    lines = patch_text.split("\n")
    if lines and lines[-1] == "":
        lines.pop()
    i, n = 0, len(lines)
    if n == 0:
        return files, ["empty patch"]
    while i < n:
        m = HEADER_RE.match(lines[i])
        if not m and lines[i].startswith("diff --git "):
            problems.append(f"unsupported characters or form in path on line {i + 1}: {lines[i][:60]!r}")
            return files, problems
        if not m:
            problems.append(f"unexpected line {i + 1} outside a file section: {lines[i][:60]!r}")
            return files, problems
        a, b = m.group(1), m.group(2)
        i += 1
        if a != b:
            problems.append(f"rename or copy between {a} and {b}")
        problems += path_problems(b)
        if b in files:
            problems.append(f"file appears twice: {b}")
        kind = "modify"
        minus = plus = None
        # Extended headers.
        while i < n and not lines[i].startswith("diff --git ") and not lines[i].startswith("@@"):
            h = lines[i]
            if h == "new file mode 100644":
                kind = "add"
            elif h == "deleted file mode 100644":
                kind = "delete"
            elif INDEX_RE.match(h):
                pass
            elif h.startswith("--- "):
                minus = h[4:]
            elif h.startswith("+++ "):
                plus = h[4:]
            elif h.startswith(("new file mode", "deleted file mode", "old mode", "new mode")):
                problems.append(f"file mode not allowed for {b} ({h}); only regular non-executable files")
            elif h.startswith(("GIT binary patch", "Binary files")):
                problems.append(f"binary content in {b}")
            elif h.startswith(("similarity index", "dissimilarity index", "rename ", "copy ")):
                problems.append(f"rename or copy header for {b}")
            else:
                problems.append(f"unexpected header for {b}: {h[:60]!r}")
            i += 1
        want_minus = "/dev/null" if kind == "add" else f"a/{b}"
        want_plus = "/dev/null" if kind == "delete" else f"b/{b}"
        if (minus, plus) != (want_minus, want_plus):
            problems.append(f"file header mismatch for {b}")
        hunks = 0
        while i < n and not lines[i].startswith("diff --git "):
            h = lines[i]
            if h.startswith("@@ "):
                hunks += 1
            elif hunks == 0 or not (h[:1] in (" ", "+", "-") or h == "\\ No newline at end of file" or h == ""):
                problems.append(f"unexpected content line in {b}: {h[:60]!r}")
                break
            i += 1
        if hunks == 0:
            problems.append(f"no content change for {b}")
        problems += db_problems(b, kind)
        files[b] = kind
    if len(files) > MAX_FILES:
        problems.append(f"{len(files)} files changed; limit is {MAX_FILES}")
    return files, problems


def check(patch_path, meta_path, expected_base):
    problems = []
    raw = open(patch_path, "rb").read()
    if len(raw) > MAX_PATCH_BYTES:
        problems.append(f"patch is {len(raw)} bytes; limit is {MAX_PATCH_BYTES}")
    if b"\x00" in raw:
        problems.append("NUL byte in patch")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return problems + ["patch is not UTF-8"], {}
    if "\r" in text:
        problems.append("carriage return in patch")
    if any(ord(c) < 32 and c not in "\n\t" for c in text):
        problems.append("control character in patch")
    try:
        meta = json.load(open(meta_path))
    except (OSError, ValueError):
        return problems + ["metadata is not valid JSON"], {}
    if not isinstance(meta, dict) or set(meta) != {"base_sha"}:
        problems.append("metadata must contain exactly base_sha")
    elif not (isinstance(meta["base_sha"], str) and SHA_RE.match(meta["base_sha"])):
        problems.append("base_sha is not a full commit SHA")
    elif not SHA_RE.match(expected_base or "") or meta["base_sha"] != expected_base:
        problems.append("base_sha does not match the commit the job recorded before Claude ran")
    files, p = parse(text)
    return problems + p, files


def post(patch_path, worktree):
    files, problems = parse(open(patch_path, encoding="utf-8").read())
    root = os.path.realpath(worktree)
    for p, kind in files.items():
        full = os.path.join(root, p)
        # Every existing parent must be a real directory inside the worktree (no symlinked parents).
        cur = root
        for part in p.split("/")[:-1]:
            cur = os.path.join(cur, part)
            if os.path.islink(cur) or (os.path.lexists(cur) and not os.path.isdir(cur)):
                problems.append(f"parent of {p} is not a plain directory")
                break
            if kind != "delete" and not os.path.isdir(cur):
                problems.append(f"parent of {p} is missing")
                break
        if kind == "delete":
            if os.path.lexists(full):
                problems.append(f"{p} should be deleted but exists")
            continue
        try:
            st = os.lstat(full)
        except OSError:
            problems.append(f"{p} missing after apply")
            continue
        if not stat.S_ISREG(st.st_mode):
            problems.append(f"{p} is not a regular file")
        elif st.st_mode & 0o111:
            problems.append(f"{p} is executable")
        elif st.st_size > MAX_FILE_BYTES:
            problems.append(f"{p} is {st.st_size} bytes; limit is {MAX_FILE_BYTES}")
        if os.path.commonpath([root, os.path.realpath(full)]) != root:
            problems.append(f"{p} resolves outside the worktree")
    return problems, files


def main(argv):
    if len(argv) == 5 and argv[1] == "check":
        problems, files = check(argv[2], argv[3], argv[4])
    elif len(argv) == 4 and argv[1] == "post":
        problems, files = post(argv[2], argv[3])
    else:
        print(__doc__, file=sys.stderr)
        return 2
    for p in problems:
        print(f"REJECT {p}", file=sys.stderr)
    if problems:
        return 1
    print(f"ACCEPT {len(files)} file(s): " + ", ".join(f"{k}:{v}" for k, v in sorted(files.items())))
    for k in sorted(files):
        if k.lower().startswith(DB_ROOT):
            print(f"FLAG db-migration {k}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except Exception as e:  # fail closed on anything unexpected
        print(f"REJECT validator internal error: {type(e).__name__}", file=sys.stderr)
        sys.exit(1)
