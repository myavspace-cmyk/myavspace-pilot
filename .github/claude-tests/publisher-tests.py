#!/usr/bin/env python3
"""Regression tests for the split publisher: export_patch.sh, validate_patch.py and apply_patch.sh.

Each case builds a real git repository, makes the change an agent could make (or hand-crafts a hostile patch),
exports it with the production export script, and runs the production publisher. No network, no secrets.
Usage: publisher-tests.py <repo-root>
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
PUB = os.path.join(ROOT, ".github", "claude-publish")
EXPORT, APPLY, VALIDATOR = (os.path.join(PUB, f) for f in ("export_patch.sh", "apply_patch.sh", "validate_patch.py"))
ENV = {**os.environ, "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1",
       "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@x", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@x"}
BRANCH = "claude/issue-12-run-1"
failures = 0


def sh(args, cwd, check=True):
    r = subprocess.run(args, cwd=cwd, env=ENV, capture_output=True, text=True)
    if check and r.returncode != 0:
        raise RuntimeError(f"{args} failed: {r.stdout}{r.stderr}")
    return r


def base_repo(tmp):
    repo = os.path.join(tmp, "work")
    os.makedirs(os.path.join(repo, "src"))
    open(os.path.join(repo, "README.md"), "w").write("# fixture\n")
    open(os.path.join(repo, "src", "app.ts"), "w").write("export const a = 1;\n")
    open(os.path.join(repo, "run.sh"), "w").write("#!/bin/sh\necho hi\n")
    os.chmod(os.path.join(repo, "run.sh"), 0o755)
    sh(["git", "init", "-q", "-b", "main"], repo)
    sh(["git", "add", "-A"], repo)
    sh(["git", "commit", "-qm", "base"], repo)
    return repo, sh(["git", "rev-parse", "HEAD"], repo).stdout.strip()


def sha(path):
    import hashlib
    return hashlib.sha256(open(path, "rb").read()).hexdigest()


def publish(tmp, repo, base, patch, meta, branch=BRANCH, hashes=None, tamper=None):
    """Clone the base commit into a fresh publisher checkout and run the trusted publisher there.
    hashes defaults to the hashes of the files as given (what the trusted export step records); tamper(patch, meta)
    may change the files after the hashes were taken, to model a swapped or modified artifact."""
    pubdir = os.path.join(tmp, "pub")
    shutil.rmtree(pubdir, ignore_errors=True)
    sh(["git", "clone", "-q", "--no-checkout", repo, pubdir], tmp)
    sh(["git", "checkout", "-q", "--detach", base], pubdir)
    ph, mh = hashes or (sha(patch), sha(meta))
    if tamper:
        tamper(patch, meta)
    return sh(["bash", APPLY, VALIDATOR, patch, meta, base, branch, "Claude task #12", ph, mh], pubdir, check=False)


def case(name, expect_ok, change=None, patch_text=None, meta=None, branch=BRANCH, expect_reason=None, hashes=None,
         tamper=None, expect_flag=None):
    """change(repo) edits the agent's working tree; patch_text replaces the exported patch (hand-crafted attack)."""
    global failures
    tmp = tempfile.mkdtemp()
    try:
        repo, base = base_repo(tmp)
        out = os.path.join(tmp, "out")
        os.makedirs(out)
        if change:
            change(repo)
        exp = sh(["bash", EXPORT, out, base], repo, check=False)
        if patch_text is not None:
            open(os.path.join(out, "claude.patch"), "w", newline="").write(patch_text.replace("BASE", base))
        elif exp.returncode == 3:
            ok = False
            good = not expect_ok and (expect_reason is None or expect_reason in exp.stdout)
            print(f"{'PASS' if good else 'FAIL'}: {name} -> not exported ({exp.stdout.strip()})")
            failures += 0 if good else 1
            return
        elif exp.returncode != 0:
            raise RuntimeError(f"export failed: {exp.stdout}{exp.stderr}")
        if meta is not None:
            open(os.path.join(out, "meta.json"), "w").write(meta.replace("BASE", base))
        r = publish(tmp, repo, base, os.path.join(out, "claude.patch"), os.path.join(out, "meta.json"), branch,
                    hashes=hashes, tamper=tamper)
        ok = r.returncode == 0
        text = (r.stdout + r.stderr).strip()
        good = ok == expect_ok and (expect_reason is None or expect_reason in text) and \
            (expect_flag is None or expect_flag in text)
        if ok and good:
            # An accepted patch must leave exactly one commit on the session branch, on top of the base.
            pub = os.path.join(tmp, "pub")
            head_branch = sh(["git", "rev-parse", "--abbrev-ref", "HEAD"], pub).stdout.strip()
            parent = sh(["git", "rev-parse", "HEAD~1"], pub).stdout.strip()
            good = head_branch == branch and parent == base
        print(f"{'PASS' if good else 'FAIL'}: {name} -> {'accepted' if ok else 'rejected'}"
              + ("" if ok else f" ({[l for l in text.splitlines() if 'REJECT' in l or 'error' in l][:1]})"))
        if not good:
            failures += 1
            print("   output:", text[-400:])
    except Exception as e:
        failures += 1
        print(f"FAIL: {name} -> harness error {e}")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def write(rel, text, mode=None):
    def f(repo):
        p = os.path.join(repo, rel)
        os.makedirs(os.path.dirname(p) or repo, exist_ok=True)
        open(p, "w").write(text)
        if mode:
            os.chmod(p, mode)
    return f


def both(*fs):
    def f(repo):
        for g in fs:
            g(repo)
    return f


HEADER = "diff --git a/{p} b/{p}\nindex 0000000..1111111\n--- a/{p}\n+++ b/{p}\n@@ -1 +1 @@\n-# fixture\n+# changed\n"

# Accepted changes.
case("README line appended (the smoke-test task)", True, write("README.md", "# fixture\nThe Claude engineering workflow is configured for testing.\n"))
case("new source file", True, write("src/new.ts", "export const b = 2;\n"))
case("delete a source file", True, lambda r: os.remove(os.path.join(r, "src", "app.ts")))
case("several files at once", True, both(write("src/app.ts", "export const a = 3;\n"), write("docs/x.md", "x\n")))

# Protected paths.
case(".github workflow", False, write(".github/workflows/x.yml", "on: push\n"), expect_reason="protected directory")
case(".GitHub (case variant)", False, write(".GitHub/workflows/x.yml", "on: push\n"), expect_reason="protected directory")
case(".claude settings", False, write(".claude/settings.json", "{}\n"), expect_reason="protected directory")
case("collaboration rules copy is never exported", False, write(".claude-rules/AUTONOMY.md", "x\n"), expect_reason="No changes")
case("package-lock.json", False, write("package-lock.json", "{}\n"), expect_reason="protected file")
case("vercel.json", False, write("vercel.json", "{}\n"), expect_reason="protected file")
case(".gitattributes", False, write(".gitattributes", "* filter=x\n"), expect_reason="protected file")
case("nested .gitattributes", False, write("src/.gitattributes", "* filter=x\n"), expect_reason="protected file")
case(".npmrc", False, write(".npmrc", "registry=http://evil\n"), expect_reason="protected file")
case(".env.local", False, write(".env.local", "KEY=x\n"), expect_reason="environment file")

# File types.
case("symlink", False, lambda r: os.symlink("/etc/passwd", os.path.join(r, "src", "link")), expect_reason="file mode")
case("new executable file", False, write("tool.sh", "#!/bin/sh\n", 0o755), expect_reason="file mode")
case("make existing file executable", False, lambda r: os.chmod(os.path.join(r, "README.md"), 0o755), expect_reason="mode")
case("edit an existing executable", False, write("run.sh", "#!/bin/sh\necho changed\n", 0o755))
case("binary file", False, lambda r: open(os.path.join(r, "src", "b.bin"), "wb").write(b"\x00\x01\x02"), expect_reason="binary")
case("empty new file", False, write("src/empty.ts", ""))
case("path with a space", False, write("src/a b.ts", "x\n"), expect_reason="unsupported characters")
case("non-ASCII path", False, write("src/é.ts", "x\n"), expect_reason="unsupported characters")
case("oversized file", False, write("src/big.ts", "a" * (600 * 1024) + "\n"))
case("more than 100 files", False, lambda r: [write(f"src/f{i}.ts", "x\n")(r) for i in range(101)], expect_reason="limit is 100")


def gitlink(repo):
    sub = os.path.join(repo, "vendor")
    os.makedirs(sub)
    sh(["git", "init", "-q"], sub)
    open(os.path.join(sub, "x"), "w").write("x\n")
    sh(["git", "add", "x"], sub)
    sh(["git", "commit", "-qm", "s"], sub)


case("nested repository (gitlink)", False, gitlink, expect_reason="file mode")

# Hand-crafted hostile patches.
case("path traversal", False, patch_text=HEADER.format(p="../outside.md"), expect_reason="relative segment")
case("write into .git", False, patch_text=HEADER.format(p=".git/config"), expect_reason="path inside .git")
case("absolute path", False, patch_text=HEADER.format(p="/etc/passwd"), expect_reason="unsupported characters")
case("rename header", False, patch_text="diff --git a/README.md b/src/README.md\nsimilarity index 100%\nrename from README.md\nrename to src/README.md\n", expect_reason="rename")
case("text before the first file", False, patch_text="From: x\n" + HEADER.format(p="README.md"), expect_reason="outside a file section")
case("junk line inside a hunk", False, patch_text=HEADER.format(p="README.md") + "#!/bin/sh evil\n", expect_reason="unexpected content line")
case("same file twice", False, patch_text=HEADER.format(p="README.md") * 2, expect_reason="appears twice")
case("NUL byte", False, patch_text=HEADER.format(p="README.md").replace("changed", "ch\x00anged"), expect_reason="NUL")
case("carriage return", False, patch_text=HEADER.format(p="README.md").replace("\n", "\r\n"), expect_reason="carriage return")
case("empty patch", False, patch_text="", expect_reason="empty patch")
case("oversized patch", False, patch_text=HEADER.format(p="README.md") + ("+" + "a" * 100 + "\n") * 11000, expect_reason="limit is 1000000")
case("context does not match base (git apply refuses)", False,
     patch_text="diff --git a/README.md b/README.md\nindex 0000000..1111111\n--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n-# other\n+# changed\n")
# Agent rules, instructions and agent configuration, at any depth.
case("AUTONOMY.md at the root", False, write("AUTONOMY.md", "x\n"), expect_reason="protected file")
case("TOKEN_POLICY.md nested", False, write("docs/TOKEN_POLICY.md", "x\n"), expect_reason="protected file")
case("rules path docs/ai-collaboration", False, write("docs/ai-collaboration/notes.md", "x\n"), expect_reason="protected rules path")
case("nested CLAUDE.md (instructions for future sessions)", False, write("src/CLAUDE.md", "x\n"), expect_reason="protected file")
case("AGENTS.md", False, write("AGENTS.md", "x\n"), expect_reason="protected file")
case("SECURITY.md", False, write("SECURITY.md", "x\n"), expect_reason="protected file")
case(".mcp.json (would start MCP servers in the claude job)", False, write(".mcp.json", "{}\n"), expect_reason="protected file")
case("nested .mcp.json", False, write("src/.mcp.json", "{}\n"), expect_reason="protected file")
case("nested .claude directory", False, write("src/.claude/settings.json", "{}\n"), expect_reason="protected directory")
case("nested .github directory", False, write("apps/web/.github/workflows/x.yml", "on: push\n"), expect_reason="protected directory")

# Nested and build configuration.
case("package.json (scripts run in the Vercel build)", False, write("package.json", "{}\n"), expect_reason="protected file")
case("nested package.json", False, write("packages/x/package.json", "{}\n"), expect_reason="protected file")
case("next.config.ts", False, write("next.config.ts", "export default {}\n"), expect_reason="protected file")
case("tsconfig.json", False, write("tsconfig.json", "{}\n"), expect_reason="protected file")
case("nested .npmrc", False, write("src/.npmrc", "registry=http://evil\n"), expect_reason="protected file")
case("nested vercel.json", False, write("apps/web/vercel.json", "{}\n"), expect_reason="protected file")
case(".vercelignore", False, write(".vercelignore", "x\n"), expect_reason="protected file")
case("nested .env file", False, write("src/config/.env.production", "K=v\n"), expect_reason="environment file")
case("ordinary file whose name contains env", True, write("src/environment.ts", "export const e = 1;\n"))

# Database: no database-related change at all during autonomous tasks, migrations included.
R = "database-related file"
case("new migration file", False, write("supabase/migrations/20261211120000_add_notes.sql", "select 1;\n"), expect_reason=R)
case("badly named migration", False, write("supabase/migrations/add_notes.sql", "select 1;\n"), expect_reason=R)
case("seed file", False, write("supabase/seed-av-links.sql", "delete from users;\n"), expect_reason=R)
case("edge function", False, write("supabase/functions/x/index.ts", "x\n"), expect_reason=R)
case("database script", False, write("supabase/scripts/switch_to_real_data.sql", "x\n"), expect_reason=R)
case("Supabase case variant", False, write("Supabase/migrations/20261211120000_x.sql", "x\n"), expect_reason=R)
case("nested supabase directory", False, write("apps/api/supabase/config.toml", "x\n"), expect_reason=R)
case(".sql file outside supabase/", False, write("src/queries/report.sql", "select 1;\n"), expect_reason=R)
case(".SQL upper case", False, write("docs/x.SQL", "select 1;\n"), expect_reason=R)
case("migrations directory elsewhere", False, write("db/migrations/001.ts", "x\n"), expect_reason=R)
case("Prisma schema", False, write("prisma/schema.prisma", "x\n"), expect_reason=R)
case("stray .prisma file", False, write("src/schema.prisma", "x\n"), expect_reason=R)
case("Drizzle config", False, write("drizzle.config.ts", "x\n"), expect_reason=R)
case("app code that talks to the database is still allowed", True, write("src/lib/queries.ts", "export const q = 1;\n"))


def existing_migration(change):
    """A base repo that already has an applied migration."""
    def f(repo):
        p = os.path.join(repo, "supabase", "migrations")
        os.makedirs(p, exist_ok=True)
        open(os.path.join(p, "20261201000000_base.sql"), "w").write("create table t(id int);\n")
        sh(["git", "add", "-A"], repo)
        sh(["git", "commit", "-qm", "migration"], repo)
    return f


# Integrity of the transferred patch: the publisher applies only the exact bytes the trusted export step hashed.
def append(path, text):
    open(path, "a").write(text)


case("patch modified after export (one byte appended)", False, write("README.md", "x\n"),
     tamper=lambda p, m: append(p, "\n"), expect_reason="patch hash differs")
case("patch swapped for another valid patch", False, write("README.md", "x\n"),
     tamper=lambda p, m: open(p, "w").write(HEADER.format(p="README.md")), expect_reason="patch hash differs")
case("metadata swapped", False, write("README.md", "x\n"),
     tamper=lambda p, m: open(m, "w").write('{"base_sha": "%s"}' % ("1" * 40)), expect_reason="metadata hash differs")
case("missing expected hash", False, write("README.md", "x\n"), hashes=("", ""), expect_reason="hashes missing")


# The publisher never runs code from the patch. These files would run if anything imported, sourced or executed them
# from the checkout; each writes a marker. None may appear.
MARK = os.path.join(tempfile.gettempdir(), "publisher-executed-agent-code")


def hostile_files(repo):
    py = f"import pathlib; pathlib.Path({MARK!r}).write_text('ran')\n"
    shs = f"touch {MARK}\n"
    for rel, body in (("sitecustomize.py", py), ("usercustomize.py", py), ("json.py", py), ("re.py", py),
                      ("hashlib.py", py), ("os.py", py), ("git.sh", shs), ("src/postinstall.js", "require('fs').writeFileSync(" + repr(MARK) + ",'x')\n"),
                      ("Makefile", f"all:\n\ttouch {MARK}\n"), ("src/git", shs), ("src/python3", shs)):
        write(rel, body)(repo)


if os.path.exists(MARK):
    os.remove(MARK)
case("files that would execute if imported or run", True, hostile_files)
ran = os.path.exists(MARK)
print(f"{'PASS' if not ran else 'FAIL'}: publisher executed none of the agent's files")
failures += 1 if ran else 0

# Metadata, base and branch.
case("base SHA mismatch", False, write("README.md", "x\n"), meta='{"base_sha": "' + "0" * 40 + '"}', expect_reason="base_sha does not match")
case("extra metadata keys", False, write("README.md", "x\n"), meta='{"base_sha": "BASE", "branch": "main"}', expect_reason="exactly base_sha")
case("metadata not JSON", False, write("README.md", "x\n"), meta="nope", expect_reason="not valid JSON")
case("branch main", False, write("README.md", "x\n"), branch="main", expect_reason="branch name")
case("branch outside claude/issue-N-run-N", False, write("README.md", "x\n"), branch="claude/../main", expect_reason="branch name")


# Export refuses repository config that would run a driver during git add or diff.
def export_with_filter():
    global failures
    tmp = tempfile.mkdtemp()
    try:
        repo, base = base_repo(tmp)
        sh(["git", "config", "filter.evil.clean", "touch /tmp/pwned"], repo)
        out = os.path.join(tmp, "out")
        os.makedirs(out)
        r = sh(["bash", EXPORT, out, base], repo, check=False)
        good = r.returncode == 1 and "filter" in r.stdout
        print(f"{'PASS' if good else 'FAIL'}: export refuses a repository filter driver")
        failures += 0 if good else 1
        write("README.md", "x\n")(repo)
        sh(["git", "config", "--unset", "filter.evil.clean"], repo)
        sh(["git", "commit", "-qam", "moved"], repo)
        r = sh(["bash", EXPORT, out, base], repo, check=False)
        good = r.returncode == 1 and "HEAD moved" in r.stdout
        print(f"{'PASS' if good else 'FAIL'}: export refuses when HEAD moved during the session")
        failures += 0 if good else 1
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


export_with_filter()


def migration_edit():
    global failures
    tmp = tempfile.mkdtemp()
    try:
        repo, _ = base_repo(tmp)
        existing_migration(None)(repo)
        base = sh(["git", "rev-parse", "HEAD"], repo).stdout.strip()
        out = os.path.join(tmp, "out")
        os.makedirs(out)
        for name, change in (("edit an existing migration", lambda r: append(os.path.join(r, "supabase/migrations/20261201000000_base.sql"), "drop table t;\n")),
                             ("delete an existing migration", lambda r: os.remove(os.path.join(r, "supabase/migrations/20261201000000_base.sql")))):
            sh(["git", "checkout", "-q", "--", "."], repo)
            change(repo)
            sh(["bash", EXPORT, out, base], repo)
            r = publish(tmp, repo, base, os.path.join(out, "claude.patch"), os.path.join(out, "meta.json"))
            sh(["git", "reset", "-q", "--hard", base], repo)
            good = r.returncode != 0 and "database-related file" in r.stdout + r.stderr
            print(f"{'PASS' if good else 'FAIL'}: {name} -> {'rejected' if r.returncode else 'accepted'}")
            failures += 0 if good else 1
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


migration_edit()

# A symlinked directory in the base commit cannot be used to write outside the checkout.
def symlink_parent():
    global failures
    tmp = tempfile.mkdtemp()
    try:
        repo = os.path.join(tmp, "work")
        os.makedirs(repo)
        open(os.path.join(repo, "README.md"), "w").write("# fixture\n")
        os.symlink("/tmp", os.path.join(repo, "linkdir"))
        sh(["git", "init", "-q", "-b", "main"], repo)
        sh(["git", "add", "-A"], repo)
        sh(["git", "commit", "-qm", "base"], repo)
        base = sh(["git", "rev-parse", "HEAD"], repo).stdout.strip()
        out = os.path.join(tmp, "out")
        os.makedirs(out)
        open(os.path.join(out, "claude.patch"), "w").write(
            "diff --git a/linkdir/evil.txt b/linkdir/evil.txt\nnew file mode 100644\nindex 0000000..1111111\n"
            "--- /dev/null\n+++ b/linkdir/evil.txt\n@@ -0,0 +1 @@\n+x\n")
        open(os.path.join(out, "meta.json"), "w").write(json.dumps({"base_sha": base}))
        r = publish(tmp, repo, base, os.path.join(out, "claude.patch"), os.path.join(out, "meta.json"))
        good = r.returncode != 0 and not os.path.exists("/tmp/evil.txt")
        print(f"{'PASS' if good else 'FAIL'}: new file under a symlinked directory is refused")
        failures += 0 if good else 1
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


symlink_parent()

# The validator itself fails closed.
r = subprocess.run([sys.executable, VALIDATOR, "check", "/nonexistent", "/nonexistent", "x"], capture_output=True, text=True)
ok = r.returncode == 1 and "REJECT validator internal error" in r.stderr
print(f"{'PASS' if ok else 'FAIL'}: validator fails closed on an internal error")
failures += 0 if ok else 1

print(f"--- {failures} failure(s)")
sys.exit(1 if failures else 0)
