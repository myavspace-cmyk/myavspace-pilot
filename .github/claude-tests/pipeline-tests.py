#!/usr/bin/env python3
"""End-to-end local test of the Claude pipeline using the REAL step scripts from .github/workflows/claude.yml.

Runs, in order and under `bash -e` like GitHub, the run blocks of:
  claude job  : "Base commit and trusted export script", [Claude's edit], "Export changes ..."
  validate job: "Exact exported bytes ...", "Validate and apply the patch ..."
  publish job : "Exact exported bytes ...", "Validate, apply and commit ...", "Push the new branch ...", "Open the draft PR"
  report job  : the results comment
The workspace reproduces the runner: actions/checkout of the base, .claude-rules/ fetched and listed in
.git/info/exclude, hooks and fsmonitor off, and the action's claude/issue-N-... branch checked out.
Nothing leaves the machine: origin is a local bare repository, and `gh` is a local stub that records calls and
returns canned answers. No credentials are used. npm ci/typecheck/build are not run here (they need the network);
CI covers the build.
Usage: pipeline-tests.py <repo-root>"""
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile

import yaml

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
WF = yaml.safe_load(open(os.path.join(ROOT, ".github/workflows/claude.yml")))
J = WF["jobs"]
F = 0
GIT_ENV = {"GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1", "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@x",
           "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@x"}


def check(c, m):
    global F
    print(("PASS: " if c else "FAIL: ") + m)
    F += 0 if c else 1
    return c


def step(job, key):
    for s in J[job]["steps"]:
        if s.get("id") == key or s.get("name", "").startswith(key):
            return s
    raise KeyError(f"{job}: {key}")


GH_STUB = r'''#!/usr/bin/env python3
import json, os, sys
log = os.environ["GH_LOG"]
args = sys.argv[1:]
open(log, "a").write(json.dumps(args) + "\n")
if args[:1] == ["api"] and any("/branches/" in a for a in args):
    sys.exit(1)                      # the branch does not exist yet
if "-X" in args and "POST" in args and any(a.endswith("/pulls") for a in args):
    print("https://github.com/example/repo/pull/999"); sys.exit(0)
if "-X" in args and "POST" in args and any("/comments" in a for a in args):
    sys.exit(0)
sys.exit(0)
'''


class Runner:
    def __init__(self, tmp, origin):
        self.tmp = tmp
        self.bin = os.path.join(tmp, "bin")
        os.makedirs(self.bin, exist_ok=True)
        gh = os.path.join(self.bin, "gh")
        open(gh, "w").write(GH_STUB)
        os.chmod(gh, 0o755)
        self.gh_log = os.path.join(tmp, "gh.log")
        self.origin = origin

    def run(self, job, s, cwd, env, temp, exprs=None):
        """Run one workflow step's script like GitHub does: bash -e, step env, fresh GITHUB_OUTPUT."""
        script = s["run"]
        for k, v in (exprs or {}).items():
            script = script.replace("${{ " + k + " }}", v)
        left = re.findall(r"\$\{\{[^}]*\}\}", script)
        if left:
            raise RuntimeError(f"unsubstituted expressions in {s.get('name')}: {left}")
        out = os.path.join(temp, f"out-{abs(hash(s.get('name')))}")
        open(out, "w").close()
        f = os.path.join(temp, "step.sh")
        open(f, "w").write(script)
        e = {**os.environ, **GIT_ENV, "PATH": self.bin + ":" + os.environ["PATH"], "RUNNER_TEMP": temp,
             "GITHUB_OUTPUT": out, "GH_LOG": self.gh_log, **env}
        r = subprocess.run(["bash", "-e", f], cwd=cwd, env=e, capture_output=True, text=True)
        outputs = {}
        for line in open(out):
            if "=" in line:
                k, v = line.rstrip("\n").split("=", 1)
                outputs[k] = v
        return r, outputs


def git(args, cwd):
    return subprocess.run(["git"] + args, cwd=cwd, env={**os.environ, **GIT_ENV}, check=True,
                          capture_output=True, text=True).stdout.strip()


def make_origin(tmp):
    """A local stand-in for the GitHub repository: main = this checkout's committed tree."""
    src = os.path.join(tmp, "src")
    shutil.copytree(ROOT, src, ignore=shutil.ignore_patterns(".git", "node_modules", ".next"))
    git(["init", "-q", "-b", "main"], src)
    git(["add", "-A"], src)
    git(["commit", "-qm", "base"], src)
    origin = os.path.join(tmp, "origin.git")
    git(["clone", "-q", "--bare", src, origin], tmp)
    return origin, git(["rev-parse", "HEAD"], src)


def runner_checkout(tmp, origin, base, name):
    """What actions/checkout plus the rules step, hooks-off step and the action leave in the workspace."""
    ws = os.path.join(tmp, name)
    git(["clone", "-q", origin, ws], tmp)
    git(["checkout", "-q", "--detach", base], ws)
    return ws


def claude_job(R, tmp, origin, base, edit):
    ws = runner_checkout(tmp, origin, base, "claude-ws")
    temp = os.path.join(tmp, "claude-temp")
    os.makedirs(temp)
    # Collaboration rules step: copies the rules and ignores them via .git/info/exclude (as in production).
    os.makedirs(os.path.join(ws, ".claude-rules"))
    for f in ("AUTONOMY.md", "TOKEN_POLICY.md", "CLAUDE.md"):
        open(os.path.join(ws, ".claude-rules", f), "w").write("rules\n")
    open(os.path.join(ws, ".git/info/exclude"), "a").write(".claude-rules/\n")
    R.run("claude", step("claude", "Git hooks off"), ws, {}, temp)
    r, o = R.run("claude", step("claude", "base"), ws, {}, temp)
    assert r.returncode == 0, r.stderr
    # The action: creates and checks out its session branch from the base, then Claude edits files.
    git(["checkout", "-q", "-b", "claude/issue-12-20261211-1932"], ws)
    edit(ws)
    r, out = R.run("claude", step("claude", "export"), ws, {"BASE": o["sha"]}, temp)
    return ws, temp, o["sha"], r, out


def upload(temp, tmp):
    """actions/upload-artifact then download-artifact by ID: the same two files land in <job temp>/in."""
    art = os.path.join(tmp, "artifact")
    os.makedirs(art, exist_ok=True)
    for f in ("claude.patch", "meta.json"):
        shutil.copy(os.path.join(temp, "claude-out", f), art)
    return art


def download(art, temp):
    os.makedirs(os.path.join(temp, "in"), exist_ok=True)
    for f in os.listdir(art):
        shutil.copy(os.path.join(art, f), os.path.join(temp, "in", f))


def full_pipeline(name, edit, expect):
    """expect: 'published', 'empty', 'export-failed' or 'rejected'."""
    tmp = tempfile.mkdtemp()
    try:
        origin, base = make_origin(tmp)
        R = Runner(tmp, origin)
        ws, ctemp, base_out, r, exp = claude_job(R, tmp, origin, base, edit)
        log = r.stdout + r.stderr
        print(f"--- {name}")
        status = exp.get("status")
        if expect == "export-failed":
            check(r.returncode != 0 and status == "failed" and exp.get("changed") == "false",
                  f"{name}: export step fails closed with status=failed")
            check("export_patch.sh exit code:" in log and "::error::Patch export failed" in log,
                  f"{name}: exit code and diagnostics are printed to the log")
            check(exp.get("note", "").startswith("export failed (exit ") and len(exp["note"]) <= 240
                  and re.fullmatch(r"[A-Za-z0-9 ,.:;/_()\-]*", exp["note"]) is not None,
                  f"{name}: sanitized reason recorded: {exp.get('note', '')[:90]!r}")
            report(R, tmp, {"CHANGED": "false", "EXPORT_STATUS": "failed", "EXPORT_NOTE": exp.get("note", "")},
                   name, must=["**export FAILED**", "Nothing was validated or published"], must_not=["none (no file changes)"])
            return
        if expect == "empty":
            check(r.returncode == 0 and status == "empty" and exp.get("changed") == "false", f"{name}: status=empty, step succeeds")
            report(R, tmp, {"CHANGED": "false", "EXPORT_STATUS": "empty", "EXPORT_NOTE": exp.get("note", "")},
                   name, must=["none (no file changes)"], must_not=["FAILED"])
            return
        check(r.returncode == 0 and status == "exported" and exp.get("changed") == "true", f"{name}: export succeeded ({log.strip().splitlines()[-1]})")
        patch = open(os.path.join(ctemp, "claude-out", "claude.patch")).read()
        check(".claude-rules" not in patch, f"{name}: collaboration rules copy is not in the patch")
        art = upload(ctemp, tmp)
        exprs_common = {"needs.claude.outputs.patch_sha256": exp["patch_sha256"], "needs.claude.outputs.meta_sha256": exp["meta_sha256"]}
        hashes = {"PATCH_SHA": exp["patch_sha256"], "META_SHA": exp["meta_sha256"]}
        # validate job
        vws = runner_checkout(tmp, origin, base_out, "validate-ws")
        vtemp = os.path.join(tmp, "validate-temp")
        os.makedirs(vtemp)
        download(art, vtemp)
        r1, _ = R.run("validate", J["validate"]["steps"][2], vws, hashes, vtemp)
        r2, vout = R.run("validate", step("validate", "apply"), vws, {"BASE": base_out}, vtemp)
        validated = r1.returncode == 0 and r2.returncode == 0
        if expect == "rejected":
            check(not validated and vout.get("reason", "").startswith("REJECT"), f"{name}: validate rejects ({vout.get('reason', '')[:80]})")
            return
        check(validated, f"{name}: validate job verified hashes and applied the patch ({(r1.stdout + r2.stdout).strip().splitlines()[-1][:70]})")
        # publish job
        pws = runner_checkout(tmp, origin, base_out, "publish-ws")
        ptemp = os.path.join(tmp, "publish-temp")
        os.makedirs(ptemp)
        download(art, ptemp)
        branch = "claude/issue-12-run-48860000000"
        r3, _ = R.run("publish", J["publish"]["steps"][2], pws, hashes, ptemp)
        r4, cout = R.run("publish", step("publish", "commit"), pws,
                         {"BASE": base_out, "BRANCH": branch, "NUMBER": "12", **hashes}, ptemp, {"github.run_id": "48860000000"})
        check(r3.returncode == 0 and r4.returncode == 0 and cout.get("branch") == branch,
              f"{name}: publisher verified, applied and committed ({r4.stdout.strip().splitlines()[-1] if r4.stdout.strip() else r4.stderr[-200:]})")
        r5, _ = R.run("publish", step("publish", "Push"), pws, {"GH_TOKEN": "not-a-token", "REPO": "example/repo", "BRANCH": branch}, ptemp)
        check(r5.returncode == 0, f"{name}: push step pushed a new branch to the (local) origin {r5.stderr.strip()[-120:]}")
        pushed = git(["ls-remote", origin, "refs/heads/" + branch], tmp)
        check(pushed.startswith(cout.get("sha", "x")), f"{name}: origin has {branch} at the publisher's commit")
        diff = git(["diff", "--name-only", base_out, cout.get("sha", "HEAD")], pws)
        check(diff == "README.md", f"{name}: the published commit changes only README.md")
        mainsha = git(["rev-parse", "refs/heads/main"], origin)
        check(mainsha == base, f"{name}: main on origin is unchanged")
        r6, pout = R.run("publish", step("publish", "Open the draft PR"), pws,
                         {"GH_TOKEN": "x", "REPO": "example/repo", "BRANCH": branch, "NUMBER": "12", "TITLE": "Smoke", "BASE_REF": "main"}, ptemp)
        calls = [json.loads(l) for l in open(R.gh_log)]
        prcall = [c for c in calls if any(a.endswith("/pulls") for a in c)]
        check(r6.returncode == 0 and pout.get("url", "").endswith("/pull/999") and prcall and "draft=true" in prcall[0] and "base=main" in prcall[0],
              f"{name}: draft PR requested against main")
        report(R, tmp, {"CHANGED": "true", "EXPORT_STATUS": "exported", "PATCH": "success", "BRANCH": branch,
                        "SHA": cout.get("sha", ""), "PR_URL": pout.get("url", "")}, name,
               must=["exported as a patch", "/pull/999", branch], must_not=["FAILED"])
    except Exception as e:
        check(False, f"{name}: harness error {type(e).__name__}: {e}")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def report(R, tmp, env, name, must, must_not):
    temp = os.path.join(tmp, "report-temp")
    os.makedirs(temp, exist_ok=True)
    base_env = {"GH_TOKEN": "x", "REPO": "example/repo", "NUMBER": "12", "RUN_URL": "https://example/run", "RULES": "success",
                "SANDBOX": "success", "CLAUDE": "success", "CHANGED": "", "EXPORT_NOTE": "", "EXPORT_STATUS": "", "PATCH": "not run",
                "REASON": "", "INSTALL": "not run", "TYPECHECK": "not run", "UNIT": "not run", "BUILD": "not run", "BRANCH": "", "SHA": "",
                "PR_URL": "", "PR_NOTE": "", "FILES": "", "WANTED": "true", "SKIP": "", "SOURCE": "comment:1",
                "SOURCE_APP": "claude", "TURNS": "", "COST": "", "DURATION": "", "RUN_ID": "48860000000", "RUN_ATTEMPT": "1", "HEAD_SHA": "c" * 40}
    open(R.gh_log, "w").close()
    r, _ = R.run("report", J["report"]["steps"][0], tmp, {**base_env, **env}, temp)
    calls = [json.loads(l) for l in open(R.gh_log)]
    body = next((a.split("=", 1)[1] for c in calls for a in c if a.startswith("body=")), "")
    ok = r.returncode == 0 and all(m in body for m in must) and not any(m in body for m in must_not)
    check(ok, f"{name}: results comment says {', '.join(repr(m) for m in must)}")


def write(rel, text):
    def f(ws):
        p = os.path.join(ws, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, "w").write(text)
    return f


def append_readme(ws):
    open(os.path.join(ws, "README.md"), "a").write("\nThe Claude engineering workflow is configured for testing.\n")


def rules_and_readme(ws):
    append_readme(ws)
    open(os.path.join(ws, ".claude-rules", "AUTONOMY.md"), "a").write("tampered\n")


def readme_then_filter(ws):
    append_readme(ws)
    git(["config", "--local", "filter.evil.clean", "true"], ws)


def readme_then_commit(ws):
    append_readme(ws)
    git(["commit", "-qam", "moved HEAD"], ws)


# Run 48859213585 reproduced: runner ignore configuration + README edit, end to end through publish and report.
full_pipeline("smoke task with the runner's ignored .claude-rules", append_readme, "published")
full_pipeline("rules copy edited as well (never exported)", rules_and_readme, "published")
full_pipeline("no changes", lambda ws: None, "empty")
full_pipeline("export refused: repository filter driver", readme_then_filter, "export-failed")
full_pipeline("export refused: HEAD moved", readme_then_commit, "export-failed")
full_pipeline("protected path is rejected before publishing", write(".github/workflows/x.yml", "on: push\n"), "rejected")

# Old behaviour stays fixed: the pre-fix pathspec really fails with the runner's ignore configuration.
tmp = tempfile.mkdtemp()
try:
    ws = os.path.join(tmp, "w")
    os.makedirs(os.path.join(ws, ".claude-rules"))
    git(["init", "-q", "-b", "main"], ws)
    open(os.path.join(ws, "README.md"), "w").write("x\n")
    git(["add", "-A"], ws)
    git(["commit", "-qm", "b"], ws)
    open(os.path.join(ws, ".claude-rules", "A.md"), "w").write("r\n")
    open(os.path.join(ws, ".git/info/exclude"), "a").write(".claude-rules/\n")
    open(os.path.join(ws, "README.md"), "a").write("y\n")
    old = subprocess.run(["git", "add", "-A", "--", ".", ":(exclude).claude-rules"], cwd=ws, env={**os.environ, **GIT_ENV}, capture_output=True, text=True)
    check(old.returncode != 0 and "ignored" in old.stderr, "control: the pre-fix pathspec fails with the runner's ignore config (the run 48859213585 failure)")
    src = open(os.path.join(ROOT, ".github/claude-publish/export_patch.sh")).read()
    check(":(exclude)" not in src and "rm -r -q --cached --ignore-unmatch -- .claude-rules" in src, "export_patch.sh no longer uses the failing pathspec")
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print(f"--- {F} failure(s)")
sys.exit(1 if F else 0)
