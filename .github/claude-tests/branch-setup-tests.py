#!/usr/bin/env python3
"""Regression tests for run 49523499124 ("HEAD moved during the session; refusing" on a correction task).

Root cause: claude-code-action (tag mode, issue_comment) prepares its own working branch. It fetches a SOURCE branch,
checks it out and creates claude/issue-<n>-<date> from it (src/github/operations/branch.ts at the pinned commit
d305b0f: `git fetch origin <source> --depth=1; git checkout <source> --; git checkout -b <new>`). The source is the
`base_branch` input, or the repository's default branch when it is empty. The workflow pinned the checkout to the
correction base commit but did not pass `base_branch`, so the action switched the working tree back to main before
Claude started. Claude's edits then sat on main, and export_patch.sh correctly refused because HEAD was no longer the
pinned base.

The fix passes `base_branch: ${{ steps.wanted.outputs.base_ref }}` (main, or the validated correction branch), so
the action branches from the pinned commit. The HEAD check in export_patch.sh is unchanged: if the base branch moves
after it was pinned, or main moves during a run, the export still refuses.

These tests build real git repositories and run the real export_patch.sh after reproducing the action's branch setup
exactly. The source branch for the correction case is read from the workflow, so the wiring is what is tested.
Usage: branch-setup-tests.py <repo-root>"""
import os
import re
import shutil
import subprocess
import sys
import tempfile

import yaml

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
EXPORT = os.path.join(ROOT, ".github/claude-publish/export_patch.sh")
F = 0


def check(cond, msg):
    global F
    print(("PASS: " if cond else "FAIL: ") + msg)
    F += 0 if cond else 1


wf = yaml.safe_load(open(os.path.join(ROOT, ".github/workflows/claude.yml")))
steps = wf["jobs"]["claude"]["steps"]
action = next(s for s in steps if str(s.get("uses", "")).startswith("anthropics/claude-code-action@"))
checkout = next(s for s in steps if str(s.get("uses", "")).startswith("actions/checkout@"))
BASE_BRANCH_EXPR = (action.get("with") or {}).get("base_branch")
CHECKOUT_REF_EXPR = (checkout.get("with") or {}).get("ref")

ENV = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t",
       "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1"}


def git(cwd, *a, ok=True):
    r = subprocess.run(["git", "-c", "init.defaultBranch=main", "-c", "advice.detachedHead=false", *a], cwd=cwd, env=ENV,
                       capture_output=True, text=True)
    if ok and r.returncode != 0:
        raise RuntimeError(f"git {' '.join(a)}: {r.stderr}")
    return r.stdout.strip()


def commit(repo, path, text, msg):
    with open(os.path.join(repo, path), "w") as f:
        f.write(text)
    git(repo, "add", path)
    git(repo, "commit", "-q", "-m", msg)
    return git(repo, "rev-parse", "HEAD")


def origin():
    """main (M1) <- correction branch claude/issue-12-run-5 (C1, a publisher draft); then main moves on (M2)."""
    d = tempfile.mkdtemp()
    seed = os.path.join(d, "seed")
    os.makedirs(seed)
    git(seed, "init", "-q")
    m1 = commit(seed, "app.txt", "v1\n", "M1")
    git(seed, "checkout", "-q", "-b", "claude/issue-12-run-5")
    c1 = commit(seed, "feature.txt", "draft\n", "C1 publisher draft")
    git(seed, "checkout", "-q", "main")
    m2 = commit(seed, "other.txt", "merged elsewhere\n", "M2 main moved on")
    bare = os.path.join(d, "origin.git")
    git(d, "clone", "-q", "--bare", seed, bare)
    return d, bare, {"M1": m1, "C1": c1, "M2": m2}


def resolve(expr, outputs, github_sha):
    """Evaluates the two workflow expressions used here: `${{ a || b }}` with step outputs and github.sha."""
    if expr is None:
        return None
    m = re.fullmatch(r"\$\{\{\s*(.+?)\s*\}\}", expr.strip())
    assert m, expr
    for part in [p.strip() for p in m.group(1).split("||")]:
        if part == "github.sha":
            v = github_sha
        elif part.startswith("steps.wanted.outputs."):
            v = outputs.get(part.rsplit(".", 1)[1], "")
        elif part.startswith("'") and part.endswith("'"):
            v = part[1:-1]
        else:
            raise AssertionError(f"unexpected expression part {part!r}")
        if v:
            return v
    return ""


def run(name, outputs, github_sha, source_override=None, move_base_to=None, move_main=False, expect=0, expect_msg=None):
    d, bare, shas = origin()
    try:
        work = os.path.join(d, "work")
        # actions/checkout: fetch and check out the pinned ref, detached.
        git(d, "clone", "-q", bare, work)
        ref = resolve(CHECKOUT_REF_EXPR, outputs, shas[github_sha])
        ref = shas.get(ref, ref)
        git(work, "checkout", "-q", "--force", ref)
        # actions/checkout of a SHA leaves a detached HEAD and no local branches; drop the ones `git clone` made.
        for b in git(work, "for-each-ref", "--format=%(refname:short)", "refs/heads").split():
            git(work, "branch", "-q", "-D", b)
        base = git(work, "rev-parse", "HEAD")  # the workflow's `base` step records this as BASE
        # Changes on the remote between the checkout and the action's own fetch.
        if move_base_to or move_main:
            other = os.path.join(d, "other")
            git(d, "clone", "-q", bare, other)
            if move_base_to:
                git(other, "checkout", "-q", "claude/issue-12-run-5")
                commit(other, "feature.txt", "pushed later\n", "C2 someone pushed")
                git(other, "push", "-q", "origin", "claude/issue-12-run-5")
            if move_main:
                git(other, "checkout", "-q", "main")
                commit(other, "app.txt", "v3\n", "M3")
                git(other, "push", "-q", "origin", "main")
        # claude-code-action branch setup (pinned d305b0f, non-signing path).
        source = source_override if source_override is not None else (resolve(BASE_BRANCH_EXPR, outputs, "") or "main")
        git(work, "fetch", "-q", "origin", source, "--depth=1")
        git(work, "checkout", "-q", source, "--")
        git(work, "checkout", "-q", "-b", "claude/issue-12-20261215-1054")
        # Claude edits one file.
        with open(os.path.join(work, "feature.txt"), "a") as f:
            f.write("fixed by correction\n")
        out = os.path.join(d, "out")
        os.makedirs(out)
        r = subprocess.run(["bash", EXPORT, out, base], cwd=work, env=ENV, capture_output=True, text=True)
        msg = (r.stdout + r.stderr).strip()
        ok = r.returncode == expect and (expect_msg is None or expect_msg in msg)
        if ok and expect == 0:
            patch = open(os.path.join(out, "claude.patch")).read()
            files = re.findall(r"^diff --git a/(\S+) ", patch, re.M)
            ok = files == ["feature.txt"] and "+fixed by correction" in patch and "other.txt" not in patch
            msg += f" files={files}"
        check(ok, f"{name} -> exit {r.returncode}: {msg[:160]}")
    finally:
        shutil.rmtree(d, ignore_errors=True)


CORRECTION = {"base_ref": "claude/issue-12-run-5", "base_pin": "C1"}
PLAIN = {"base_ref": "main", "base_pin": ""}

check(CHECKOUT_REF_EXPR == "${{ steps.wanted.outputs.base_pin || github.sha }}", "checkout is pinned to the base commit or the trigger commit")
check(BASE_BRANCH_EXPR == "${{ steps.wanted.outputs.base_ref }}",
      "claude-code-action base_branch is the validated base (main or the correction branch), so it branches from the pinned commit")
check("HEAD moved during the session; refusing" in open(EXPORT).read()
      and '[ "$(git rev-parse --verify \'HEAD^{commit}\')" = "$base" ]' in open(EXPORT).read(),
      "export_patch.sh HEAD safeguard is unchanged")

# Reproduction of run 49523499124: the action's source is main (no base_branch) while the checkout was pinned to C1.
run("REPRO run 49523499124: correction task, action branches from main", CORRECTION, "M2", source_override="main",
    expect=1, expect_msg="HEAD moved during the session; refusing")
# The fix, through the workflow's own wiring.
run("correction task with the workflow's base_branch: exports only Claude's change", CORRECTION, "M2")
run("ordinary task (no base marker): unchanged, exports from main", PLAIN, "M2")
# The safeguard still holds.
run("correction branch moved after it was pinned: refused", CORRECTION, "M2", move_base_to=True,
    expect=1, expect_msg="HEAD moved during the session; refusing")
run("main moved during an ordinary task: refused (as before)", PLAIN, "M2", move_main=True,
    expect=1, expect_msg="HEAD moved during the session; refusing")
run("a source branch other than the pinned base: refused", CORRECTION, "M2", source_override="main",
    expect=1, expect_msg="HEAD moved during the session; refusing")

print(f"--- {F} failure(s)")
sys.exit(1 if F else 0)
