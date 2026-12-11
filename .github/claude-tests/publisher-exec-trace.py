#!/usr/bin/env python3
"""Proof by trace that the trusted publisher executes no agent-written code.

Builds a patch full of files that would run if anything imported, sourced or executed them, runs the production
apply_patch.sh under `strace -f -e trace=execve`, and checks that:
  * every program executed is a system binary from an allowlist (bash, git and its helpers, python3, coreutils);
  * nothing is executed from the checkout, the patch directory or any temporary directory;
  * Python is started only in isolated mode (-I), so no module in the checkout can be imported.
The workflow steps after apply_patch.sh (git push with hooks off, gh api) run no repository files either; they are
checked statically by workflow-policy-tests.py. Skips (exit 0 with a note) if strace is unavailable.
Usage: publisher-exec-trace.py <repo-root>"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
PUB = os.path.join(ROOT, ".github", "claude-publish")
if not shutil.which("strace"):
    print("SKIP: strace is not installed; run this locally or install strace")
    sys.exit(0)
ENV = {**os.environ, "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1", "GIT_AUTHOR_NAME": "t",
       "GIT_AUTHOR_EMAIL": "t@x", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@x"}
tmp = tempfile.mkdtemp()
mark = os.path.join(tmp, "MARK")


def sh(a, cwd):
    return subprocess.run(a, cwd=cwd, env=ENV, check=True, capture_output=True, text=True).stdout


work = os.path.join(tmp, "work")
os.makedirs(work)
open(os.path.join(work, "README.md"), "w").write("# fixture\n")
sh(["git", "init", "-q", "-b", "main"], work)
sh(["git", "add", "-A"], work)
sh(["git", "commit", "-qm", "base"], work)
base = sh(["git", "rev-parse", "HEAD"], work).strip()
py = f"import pathlib; pathlib.Path({mark!r}).write_text('ran')\n"
for rel, body in (("sitecustomize.py", py), ("json.py", py), ("os.py", py), ("re.py", py), ("hashlib.py", py),
                  ("git.sh", f"touch {mark}\n"), ("src/git", f"touch {mark}\n"), ("Makefile", f"all:\n\ttouch {mark}\n")):
    p = os.path.join(work, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, "w").write(body)
out = os.path.join(tmp, "out")
os.makedirs(out)
sh(["bash", os.path.join(PUB, "export_patch.sh"), out, base], work)
pub = os.path.join(tmp, "pub")
sh(["git", "clone", "-q", "--no-checkout", work, pub], tmp)
sh(["git", "checkout", "-q", "--detach", base], pub)
pfile, mfile = os.path.join(out, "claude.patch"), os.path.join(out, "meta.json")
h = lambda f: hashlib.sha256(open(f, "rb").read()).hexdigest()
trace = os.path.join(tmp, "trace.txt")
r = subprocess.run(["strace", "-f", "-qq", "-e", "trace=execve", "-e", "signal=none", "-o", trace, "bash",
                    os.path.join(PUB, "apply_patch.sh"), os.path.join(PUB, "validate_patch.py"), pfile, mfile, base,
                    "claude/issue-1-run-1", "msg", h(pfile), h(mfile)], cwd=pub, env=ENV, capture_output=True, text=True)
F = 0


def check(c, m):
    global F
    print(("PASS: " if c else "FAIL: ") + m)
    F += 0 if c else 1


check(r.returncode == 0, "publisher accepted and committed the patch (" + r.stdout.strip().splitlines()[-1] + ")")
execs = []
for line in open(trace):
    m = re.search(r'execve\("([^"]+)", \[(.*?)\]', line)
    if m and "= -1" not in line:
        execs.append((m.group(1), m.group(2)))
progs = sorted({os.path.realpath(p) for p, _ in execs})
print("Executed programs:", ", ".join(progs))
# /usr/lib/cargo/bin/coreutils/: the GitHub ubuntu image ships uutils coreutils there (root-owned system path).
allowed_dirs = ("/usr/bin/", "/bin/", "/usr/lib/git-core/", "/usr/libexec/git-core/", "/usr/local/bin/",
                "/usr/lib/cargo/bin/coreutils/")
allowed_names = {"bash", "git", "python3", "sha256sum", "grep", "cut", "sort", "cat", "head", "tr", "wc", "dash", "sh"}
check(all(p.startswith(allowed_dirs) and os.stat(p).st_uid == 0 for p in progs), "every executed program is a root-owned system binary")
check(all(os.path.basename(p) in allowed_names or "/git-core/" in p or re.match(r"python3(\.\d+)?$", os.path.basename(p))
          for p in progs), "every executed program is on the allowlist (bash, git, python3, coreutils)")
check(not any(p.startswith((tmp, pub, work, out)) or p.startswith(ROOT) and "claude-publish" not in p for p in progs),
      "nothing was executed from the checkout, the patch or a temporary directory")
pys = [a for p, a in execs if re.match(r".*/python3(\.\d+)?$", p)]
check(pys and all('"-I"' in a for a in pys), f"all {len(pys)} Python starts use isolated mode (-I)")
check(not os.path.exists(mark), "no agent-written file ran (marker absent)")
shutil.rmtree(tmp, ignore_errors=True)
print(f"--- {F} failure(s)")
sys.exit(1 if F else 0)
