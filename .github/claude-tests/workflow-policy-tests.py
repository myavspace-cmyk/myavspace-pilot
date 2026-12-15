#!/usr/bin/env python3
"""Static policy tests for the Claude workflows: credential separation, build isolation, branch and merge limits,
and the resource and spending controls. Fails if any of them drift. Usage: workflow-policy-tests.py <repo-root>"""
import glob
import json
import os
import re
import sys

import yaml

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
F = 0


def check(cond, msg):
    global F
    print(("PASS: " if cond else "FAIL: ") + msg)
    F += 0 if cond else 1


def load(name):
    d = yaml.safe_load(open(os.path.join(ROOT, ".github/workflows", name)))
    d["on"] = d.pop(True, d.get("on"))  # PyYAML reads the key `on` as True
    return d


wf = load("claude.yml")
J = wf["jobs"]
text = open(os.path.join(ROOT, ".github/workflows/claude.yml")).read()
E = "$" + "{{"

# --- Triggers and gating
check(set(wf["on"]) == {"issue_comment"}, "trigger is new issue comments only (no labels, pull_request_target, workflow_run)")
check(wf["permissions"] == {}, "workflow-level permissions are empty")
gate = "contains(fromJSON(vars.CLAUDE_COORDINATORS || '[\"myavspace-cmyk\"]'), github.actor)"
check(gate in J["claude"]["if"] and "!github.event.issue.pull_request" in J["claude"]["if"], "only coordinators start runs; pull request comments do not")

# --- Credential separation
expected = {
    "claude": {"contents": "read", "pull-requests": "read", "issues": "write", "actions": "read"},
    "validate": {"contents": "read"},
    "publish": {"contents": "write", "pull-requests": "write"},
    "report": {"contents": "read", "issues": "write"},
    "requeue": {"actions": "write"},
}
check(set(J) == set(expected), f"jobs are exactly {sorted(expected)}")
for name, perms in expected.items():
    check(J[name].get("permissions") == perms, f"{name} permissions are exactly {perms}")
check([n for n in J if J[n].get("permissions", {}).get("contents") == "write"] == ["publish"], "only publish can write repository contents")
check(not any("id-token" in J[n].get("permissions", {}) for n in J), "no job can mint an OIDC token (so no Claude App token)")
check([n for n in J if "environment" in J[n]] == ["claude"], "only the claude job uses the claude-engineering environment")
check(re.findall(r"secrets\.[A-Za-z_]+", text) == ["secrets.CLAUDE_CODE_OAUTH_TOKEN"], "the only secret referenced is the Claude token, once")
claude_steps = J["claude"]["steps"]
action = next(s for s in claude_steps if str(s.get("uses", "")).startswith("anthropics/claude-code-action"))
check(action["with"].get("github_token") == E + " github.token }}", "the action uses the read-only workflow token")
check(J["claude"]["env"].get("CLAUDE_CODE_SUBPROCESS_ENV_SCRUB") == "1", "subprocess env scrub stays on")
uses = [s["uses"] for j in J.values() for s in j["steps"] if "uses" in s]
check(all(re.search(r"@[0-9a-f]{40}$", u.split(" ")[0]) for u in uses), "every action in claude.yml is pinned to a full commit SHA")

# --- Export failures are captured and reported, never hidden (run 48859213585)
exp = next(s for s in claude_steps if s.get("id") == "export")["run"]
lines_exp = [l.strip() for l in exp.strip().split("\n") if l.strip() and not l.strip().startswith("#")]
check(lines_exp[0] == "set +e -uo pipefail", "export step runs without -e, so the exit code and diagnostics are captured")
check("status=exported" in exp and "status=empty" in exp and "status=failed" in exp and "exit 1 ;;" in exp,
      "export step distinguishes exported, empty and failed, and fails closed on failure")
check("export_patch.sh exit code:" in exp and "head -n 40" in exp and "tr -cd" in exp, "export step prints sanitized, bounded diagnostics")
rep = J["report"]["steps"][0]["run"]
check("failed) CHANGES=\"**export FAILED**" in rep and "empty) CHANGES=\"none (no file changes)\"" in rep,
      "results comment reports a failed export differently from an empty one")
check(":(exclude)" not in open(os.path.join(ROOT, ".github/claude-publish/export_patch.sh")).read(),
      "export_patch.sh does not use an exclude pathspec for ignored paths")

# --- Integrity of the transferred patch
exp = next(s for s in claude_steps if s.get("id") == "export")["run"]
check("patch_sha256=" in exp and "meta_sha256=" in exp and "sha256sum" in exp, "trusted export step records SHA-256 of patch and metadata")
for name in ("validate", "publish"):
    steps = J[name]["steps"]
    dl = [s for s in steps if str(s.get("uses", "")).startswith("actions/download-artifact")]
    check(len(dl) == 1 and dl[0]["with"].get("artifact-ids") == E + " needs.claude.outputs.artifact_id }}" and "name" not in dl[0]["with"],
          f"{name} downloads exactly one artifact, by the claude job's artifact ID")
    i = steps.index(dl[0])
    nxt = steps[i + 1].get("run", "")
    check("sha256sum -c --strict" in nxt and "./claude.patch ./meta.json " in nxt and "! -L" in nxt,
          f"{name} verifies both hashes, exact file list and regular files right after download, before using the files")
pub_run = " ".join(s.get("run", "") for s in J["publish"]["steps"])
check('"$PATCH_SHA" "$META_SHA"' in pub_run, "publisher passes the recorded hashes to apply_patch.sh (checked again there)")

# --- Isolation of the untrusted build
v = J["validate"]
vtext = json.dumps(v)
check("secrets." not in vtext and "environment" not in v, "validate has no secrets and no environment")
check(all(s.get("with", {}).get("persist-credentials") is False for s in v["steps"] if str(s.get("uses", "")).startswith("actions/checkout")),
      "validate checkout does not persist the token")
check(not any("upload-artifact" in str(s.get("uses", "")) for s in v["steps"]), "validate uploads no artifacts")
pubtext = json.dumps(J["publish"])
check("needs.validate.outputs.patch == 'success'" in J["publish"]["if"] and pubtext.count("needs.validate") == 1,
      "publish uses only validate's pass/fail, nothing it produced")
for bad in ("npm", "setup-node", "node ", "claude-code-action", "secrets."):
    check(bad not in pubtext, f"publish does not use {bad.strip()}")
caches = []
for f in glob.glob(os.path.join(ROOT, ".github/workflows/*.yml")):
    d = yaml.safe_load(open(f))
    for j in d.get("jobs", {}).values():
        for s in j.get("steps", []):
            if "actions/cache" in str(s.get("uses", "")) or "cache" in (s.get("with") or {}):
                caches.append(os.path.basename(f))
check(caches == [], "no workflow restores or saves an Actions cache (no cache poisoning path from untrusted builds)")

# --- Branch and merge limits
push = next(s for s in J["publish"]["steps"] if s.get("name", "").startswith("Push"))["run"]
check('push --no-verify origin "HEAD:refs/heads/$BRANCH"' in push and "--force" not in push and "+HEAD" not in push and "-f " not in push.replace("-f body", ""),
      "publisher pushes one new ref without force")
check('gh api "repos/$REPO/branches/$BRANCH" --silent' in push, "publisher refuses a branch that already exists")
commit = next(s for s in J["publish"]["steps"] if s.get("id") == "commit")
check(commit["env"]["BRANCH"] == "claude/issue-" + E + " github.event.issue.number }}-run-" + E + " github.run_id }}",
      "branch name comes only from trusted context (issue number and run ID)")
check('-f base="$BASE_REF" -F draft=true' in pub_run and '[[ "$BASE_REF" == main || "$BASE_REF" =~ ^claude/issue-[0-9]+-run-[0-9]+$ ]]' in pub_run,
      "PRs are always drafts and target main or a validated correction base (claude/issue-<n>-run-<id>) only")
check(not re.search(r"/merge\b|pr merge|auto_merge|automerge|ready_for_review|/reviews", text), "no job merges, enables auto-merge, marks ready or approves")
check(sum(1 for j in J.values() for s in j["steps"] if '-X POST "repos/$REPO/pulls"' in s.get("run", "")) == 1, "only one step creates a PR (publish)")
apply_sh = open(os.path.join(ROOT, ".github/claude-publish/apply_patch.sh")).read()
check("^claude/issue-[0-9]{1,7}-run-[0-9]{1,20}$" in apply_sh, "apply_patch.sh enforces the branch pattern")

# --- The publisher never executes agent-written code with write credentials
prun = [s.get("run", "") for s in J["publish"]["steps"]]
check(all("python3 -I " in r for r in prun if "python3" in r) and "python3 -I" in open(os.path.join(ROOT, ".github/claude-publish/apply_patch.sh")).read(),
      "publisher starts Python only in isolated mode (no imports from the checkout)")
scripts = re.findall(r'(?:bash|python3(?: -I)?) ("?[^ "]+"?)', " ".join(prun))
check(scripts and all(x.strip('"').startswith("$RUNNER_TEMP/p/") for x in scripts),
      "publisher runs only the trusted scripts it copied from the base commit to runner temp")
check(all("core.hooksPath=/dev/null" in r for r in prun if "git -c" in r or " push " in r) and "commit --no-verify" in open(os.path.join(ROOT, ".github/claude-publish/apply_patch.sh")).read(),
      "publisher git calls run with hooks off")
apply_step = next(s for s in J["publish"]["steps"] if s.get("id") == "commit")["run"]
check(apply_step.index("install -D -m 0444 .github/claude-publish/validate_patch.py") < apply_step.index("apply_patch.sh\" \""),
      "trusted scripts are copied before the patch is applied")

# --- Database
check("Do not create or edit database-related files" in action["with"]["claude_args"], "Claude is told database changes are out of scope")

# --- Resource and spending controls (values unchanged from main at 640e052 unless noted)
args = action["with"]["claude_args"]
lines = [l.strip() for l in args.strip().split("\n")]
check("--model claude-sonnet-5-5" in lines and "--max-turns 40" in lines and sum(l.startswith("--max-turns") for l in lines) == 1,
      "model and 40-turn limit unchanged")
check(J["claude"]["timeout-minutes"] == 50 and action["timeout-minutes"] == 40, "claude job 50 min, Claude step 40 min (unchanged)")
check(J["claude"]["concurrency"] == {"group": "claude-engineering", "cancel-in-progress": False}, "one task at a time (unchanged)")
check(J["validate"]["timeout-minutes"] == 20 and J["report"]["timeout-minutes"] == 5 and J["requeue"]["timeout-minutes"] == 5,
      "validate 20 min, report 5, requeue 5 (unchanged)")
check(J["publish"]["timeout-minutes"] == 5, "new publish job capped at 5 min")
up = next(s for s in claude_steps if s.get("id") == "upload")
check(up["with"]["retention-days"] == 3, "patch artifact kept 3 days")
check("ANTHROPIC_API_KEY" not in text and "api_key" not in text.lower(), "subscription token only: no API key, no metered billing")
st = load("claude-security-selftest.yml")
check(set(st["on"]) == {"workflow_dispatch"} and gate in st["jobs"]["selftest"]["if"] and st["jobs"]["selftest"]["timeout-minutes"] == 30,
      "self-test is manual, coordinator-only, 30 min (unchanged)")
check(st["jobs"]["selftest"]["concurrency"] == J["claude"]["concurrency"], "self-test shares the one-task concurrency group")

vsteps = {x.get("id"): x for x in J["validate"]["steps"]}
check(vsteps.get("unit", {}).get("run") == "npm run test:unit" and vsteps["unit"].get("if") == "steps.install.outcome == 'success'"
      and J["validate"]["outputs"].get("unit") == "${{ steps.unit.outcome }}", "validate runs the unit tests (no secrets) and reports the outcome")

print(f"--- {F} failure(s)")
sys.exit(1 if F else 0)
