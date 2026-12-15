#!/usr/bin/env python3
"""Tests for the read-only automation status (.github/workflows/claude-status.yml + .github/claude-status/status.sh).
Runs the real status.sh against a stub `gh` (fixtures, real jq), and checks parity with the bridge gate and the
workflow's least-privilege shape. Usage: status-tests.py <repo-root>"""
import datetime as dt
import json
import os
import re
import stat
import subprocess
import sys
import tempfile

import yaml

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
F = 0


def check(cond, msg):
    global F
    print(("PASS: " if cond else "FAIL: ") + msg)
    F += 0 if cond else 1


def text(p):
    return open(os.path.join(ROOT, p)).read()


gate_src, status_src, wf_src = text(".github/workflows/claude.yml"), text(".github/claude-status/status.sh"), text(".github/workflows/claude-status.yml")
gate = yaml.safe_load(gate_src)
wf = yaml.safe_load(wf_src)
on = wf.get("on", wf.get(True))
job = wf["jobs"]["status"]
env = next(s for s in job["steps"] if s.get("id") == "status")["env"]
genv = next(s for s in gate["jobs"]["claude"]["steps"] if s.get("id") == "wanted")["env"]

# Parity with the gate
for k, gk in (("APPS", "APPS"), ("DAILY_LIMIT_RAW", "DAILY_LIMIT"), ("COORDINATORS", "COORDINATORS"), ("ISSUES", "ISSUES")):
    check(env[k] == genv[gk], f"parity: {k} uses the gate's expression and default ({genv[gk]})")
for frag in ['.user.login == "github-actions[bot]" and .user.type == "Bot"', '(.performed_via_github_app.slug // "") == "github-actions"',
             "<!-- claude-reservation:v1 source=", "date -u -d '24 hours ago' +%Y-%m-%dT%H:%M:%SZ", "issues/comments?since=$since&per_page=100"]:
    check(frag in gate_src and frag in status_src, f"parity: same reservation rule as the gate: {frag[:60]}")

check('[[ "$DAILY_LIMIT" =~ ^[0-9]+$ ]] || DAILY_LIMIT=6' in gate_src and "else limit=6; fi" in status_src,
      "limit: the gate falls back to 6 for non-digits; the status counts the same way, and also flags it invalid (tested below)")

# Least privilege and isolation
check(set(on) == {"schedule", "workflow_dispatch"}, "triggers: hourly schedule and manual only (no comment, PR or push trigger)")
check(wf["permissions"] == {} and job["permissions"] == {"actions": "read", "issues": "write"}, "permissions: none at top level; job has actions:read, issues:write only")
check("secrets." not in wf_src, "no secrets referenced")
co = next(s for s in job["steps"] if str(s.get("uses", "")).startswith("actions/checkout@"))
check(co["with"]["persist-credentials"] is False and co["with"]["ref"] == "${{ github.sha }}", "checkout: trusted commit, no persisted credentials")
check("contains(fromJSON(vars.CLAUDE_COORDINATORS" in job["if"], "manual runs only by a coordinator")
check(job["if"].startswith("github.ref == 'refs/heads/main' &&"), "runs only on main: a manual run on another branch is skipped (trusted code only)")
check(job.get("timeout-minutes", 99) <= 5, "short timeout")
check("! grep -qF '<!-- claude-reservation:v1'" in wf_src and "<!-- no-claude -->" in wf_src, "status comment can never count as a reservation or start Claude")
check('select(.user.login == "github-actions[bot]"' in wf_src and "-X PATCH" in wf_src, "edits only its own bot comment in place")
check('(.body | endswith("<!-- claude-status:v1 -->"))' in wf_src and "printf '%s' \"<!-- claude-status:v1 -->\"" in wf_src
      and 'contains("<!-- claude-status:v1 -->")' not in wf_src,
      "status marker is the comment's last line and selection requires it at the end (a report quoting it mid-text is never selected)")
check(env.get("DISPATCH_LOGIN") == "myavspace-cmyk" and env.get("HEAD_SHA") == "${{ github.sha }}", "status carries the dispatch identity and the commit it ran")

# Upsert selection, run with jq on the workflow's own filter
import re as _re
sel = _re.search(r"--jq '(\.\[\] \| select\(\.user\.login == \"github-actions\[bot\]\".*?\| \.id)'", wf_src, _re.S).group(1)
cands = [
    {"id": 1, "user": {"login": "myavspace-cmyk"}, "performed_via_github_app": {"slug": "chatgpt-codex-connector"}, "body": "fake\n<!-- claude-status:v1 -->"},
    {"id": 2, "user": {"login": "github-actions[bot]"}, "performed_via_github_app": {"slug": "github-actions"},
     "body": "report quoting <!-- claude-status:v1 --> mid-text\n<!-- claude-report:v1 source=x started=true -->"},
    {"id": 3, "user": {"login": "github-actions[bot]"}, "performed_via_github_app": {"slug": "other"}, "body": "x\n<!-- claude-status:v1 -->"},
    {"id": 4, "user": {"login": "github-actions[bot]"}, "performed_via_github_app": {"slug": "github-actions"}, "body": "status\n<!-- claude-status:v1 -->"}]
picked = subprocess.run(["jq", "-r", sel], input=json.dumps(cands), text=True, capture_output=True).stdout.split()
check(picked == ["4"], f"upsert selects only the genuine status comment (got {picked}): not a user-posted fake, a report quoting the marker or another app")

# Behaviour: real status.sh with a stub gh
NOW = dt.datetime.now(dt.timezone.utc)
iso = lambda d: (NOW - d).strftime("%Y-%m-%dT%H:%M:%SZ")
H = dt.timedelta(hours=1)


def bot(body, ago, app="github-actions"):
    return {"user": {"login": "github-actions[bot]", "type": "Bot"}, "performed_via_github_app": {"slug": app}, "body": body,
            "created_at": iso(ago), "updated_at": iso(ago)}


def resv(run, ago):
    return bot(f"Claude task accepted: run {run} (attempt 1).\n<!-- no-claude -->\n<!-- claude-reservation:v1 source=comment:{run}0 run={run} -->", ago)


STUB = r'''#!/usr/bin/env python3
import json, os, subprocess, sys
fx = json.load(open(os.environ["FIXTURE"]))
args = sys.argv[1:]; path = next(a for a in args if a.startswith("repos/")); flt = args[args.index("--jq") + 1]
key = next((k for k in fx if k in path), None)
if key is None or fx[key] == "FAIL": sys.exit(1)
r = subprocess.run(["jq", "-r", "-c", flt], input=json.dumps(fx[key]), text=True, capture_output=True)
sys.stdout.write(r.stdout); sys.exit(r.returncode)
'''


def run(name, comments, runs, apps='["","chatgpt-codex-connector"]', limit="6", wf_state="active", fail=(), expect=None,
        coord='["myavspace-cmyk"]', issues="[12]", queued=0, errfrag=None):
    with tempfile.TemporaryDirectory() as d:
        stub = os.path.join(d, "gh")
        open(stub, "w").write(STUB)
        os.chmod(stub, os.stat(stub).st_mode | stat.S_IEXEC)
        fx = {"actions/workflows/claude.yml/runs?status=in_progress": {"total_count": sum(1 for s in runs.values() if s == "in_progress")},
              "actions/workflows/claude.yml/runs?status=queued": {"total_count": queued},
              "actions/workflows/claude.yml": {"state": wf_state}, "issues/comments?since=": comments}
        for rid, st in runs.items():
            fx[f"actions/runs/{rid}"] = {"status": st}
        for k in fail:
            fx[k] = "FAIL"
        # more specific keys first
        fx = dict(sorted(fx.items(), key=lambda kv: -len(kv[0])))
        json.dump(fx, open(os.path.join(d, "fx.json"), "w"))
        e = {**os.environ, "PATH": d + ":" + os.environ["PATH"], "FIXTURE": os.path.join(d, "fx.json"), "REPO": "o/r", "ISSUE": "12",
             "APPS": apps, "DAILY_LIMIT_RAW": limit, "COORDINATORS": coord, "ISSUES": issues, "RUN_ID": "99", "GH_TOKEN": "x",
             "DISPATCH_LOGIN": "myavspace-cmyk", "HEAD_SHA": "a" * 40, "RUN_ATTEMPT": "1"}
        r = subprocess.run(["bash", os.path.join(ROOT, ".github/claude-status/status.sh")], env=e, capture_output=True, text=True)
        if r.returncode:
            check(False, f"{name}: exit {r.returncode} {r.stderr[:200]}")
            return
        s = json.loads(r.stdout)
        LAST.clear(); LAST.update(s)
        bad = [f"{k}={s_get(s, k)!r} (want {v!r})" for k, v in expect.items() if s_get(s, k) != v]
        if errfrag and not any(errfrag in e for e in s["controls"]["config_errors"]):
            bad.append(f"config_errors {s['controls']['config_errors']} lacks {errfrag!r}")
        check(not bad, f"{name}" + (": " + "; ".join(bad) if bad else ""))


LAST = {}


def s_get(s, dotted):
    for p in dotted.split("."):
        s = s[p] if not p.isdigit() else s[int(p)]
    return s


base = [resv(101, 20 * H), resv(102, 5 * H), resv(103, 0.2 * H),
        {"user": {"login": "myavspace-cmyk", "type": "User"}, "performed_via_github_app": None,          # forged marker: ignored
         "body": "<!-- claude-reservation:v1 source=comment:1 run=1 -->", "created_at": iso(H), "updated_at": iso(H)},
        bot("status <!-- claude-status:v1 -->", 0.1 * H),                                                   # its own comment: ignored
        bot("<!-- claude-reservation:v1 source=comment:5 run=5 -->", 2 * H, app="other-app")]               # wrong app: ignored
runs = {101: "completed", 102: "completed", 103: "in_progress"}
run("a task is active (reservation + run in progress): NOT dispatchable", base, runs, expect={
    "usage.used": 3, "usage.remaining": 3, "usage.next_slot_at": None, "active_reservations.0.run_id": 103,
    "active_reservations.0.run_status": "in_progress", "runs.in_progress": 1, "controls.chatgpt_tasks_enabled": True,
    "controls.daily_task_limit": 6, "workflow.state": "active", "stopped": False, "complete": True, "idle": False, "dispatch_ok": False})
idle_runs = {101: "completed", 102: "completed", 103: "completed"}
run("idle, valid, allowance left: dispatch OK", base, idle_runs, expect={
    "usage.used": 3, "usage.remaining": 3, "active_reservations": [], "runs.in_progress": 0, "runs.queued": 0,
    "idle": True, "controls.config_valid": True, "complete": True, "dispatch_ok": True, "generated_by_run": 99,
    "status_workflow": ".github/workflows/claude-status.yml", "head_sha": "a" * 40})
run("a run is queued: NOT dispatchable", base, idle_runs, queued=1, expect={"runs.queued": 1, "idle": False, "dispatch_ok": False})
run("reservation whose run hasn't started (status queued) counts as active", base, {**idle_runs, 103: "queued"},
    expect={"active_reservations.0.run_status": "queued", "idle": False, "dispatch_ok": False})
check(True, "forged, foreign-app and status comments are not counted (covered above: used = 3)")
full = base + [resv(104 + i, (1 + i) * H) for i in range(3)]
oldest = dt.datetime.strptime(iso(20 * H), "%Y-%m-%dT%H:%M:%SZ") + dt.timedelta(hours=24)
run("limit reached: 0 remaining, next slot = oldest reservation + 24 h, no dispatch", full,
    {**runs, 104: "completed", 105: "completed", 106: "completed"},
    expect={"usage.used": 6, "usage.remaining": 0, "dispatch_ok": False, "usage.next_slot_at": oldest.strftime("%Y-%m-%dT%H:%M:%SZ")})
times = sorted(iso(h * H) for h in (20, 5, 0.2, 1, 2, 3))         # the six reservations in `full`
nth = lambda i: (dt.datetime.strptime(times[i], "%Y-%m-%dT%H:%M:%SZ") + dt.timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ")
run("limit lowered to 2 with 6 used: next slot = 5th-oldest + 24 h (usage must fall below 2)", full,
    {**runs, 103: "completed", 104: "completed", 105: "completed", 106: "completed"}, limit="2",
    expect={"usage.used": 6, "usage.remaining": 0, "usage.next_slot_at": nth(6 - 2), "dispatch_ok": False})
run("limit lowered to exactly current usage (6): next slot = oldest + 24 h", full,
    {**runs, 103: "completed", 104: "completed", 105: "completed", 106: "completed"}, limit="6",
    expect={"usage.next_slot_at": nth(0)})
run("emergency stop: daily limit 0 (idle otherwise)", base, idle_runs, limit="0", expect={"controls.daily_task_limit": 0, "stopped": True, "dispatch_ok": False})
run("emergency stop: ChatGPT app removed (idle otherwise)", base, idle_runs, apps='[""]', expect={"controls.chatgpt_tasks_enabled": False, "stopped": True, "dispatch_ok": False})
run("emergency stop: workflow disabled (idle otherwise)", base, idle_runs, wf_state="disabled_manually", expect={"workflow.state": "disabled_manually", "stopped": True, "dispatch_ok": False})
for raw, eff, valid in [("abc", 6, False), ("06", 6, True), ("08", 6, False), ("007", 6, False), ("7", 6, False),
                        ("0", 0, True), ("3", 3, True), ("9" * 40, 6, False), ("-1", 6, False), (" 3", 6, False)]:
    run(f"limit {raw[:12]!r}: effective {eff}, valid {valid} (decimal, capped at 6, no overflow)", base, idle_runs, limit=raw,
        expect={"controls.daily_task_limit": eff, "controls.daily_task_limit_valid": valid, "controls.config_valid": valid,
                **({} if valid else {"dispatch_ok": False})})
run("08 is decimal 8, not octal: reported invalid, no shell error", base, idle_runs, limit="08", expect={"complete": True})
run("raw configuration is not published", base, idle_runs, expect={"controls.config_valid": True})
check(not ({"comment_apps", "comment_apps_raw", "coordinators", "task_issues", "daily_task_limit_raw"} & set(LAST.get("controls", {}))),
      f"published controls are booleans and the effective limit only: {sorted(LAST.get('controls', {}))}")
for nm, kw, frag in [
    ("coordinators malformed JSON", {"coord": "myavspace-cmyk"}, "CLAUDE_COORDINATORS is not a JSON array of strings"),
    ("coordinators without the dispatch identity", {"coord": '["someone-else"]'}, "does not include the dispatch identity myavspace-cmyk"),
    ("coordinators wrong element type", {"coord": "[1]"}, "CLAUDE_COORDINATORS is not a JSON array of strings"),
    ("task issues malformed JSON", {"issues": "12"}, "CLAUDE_TASK_ISSUES is not a JSON array of numbers"),
    ("task issues without #12", {"issues": "[13]"}, "CLAUDE_TASK_ISSUES does not include issue 12"),
    ("task issues as strings", {"issues": '["12"]'}, "CLAUDE_TASK_ISSUES is not a JSON array of numbers"),
    ("comment apps malformed JSON", {"apps": "chatgpt-codex-connector"}, "CLAUDE_COMMENT_APPS is not a JSON array of strings")]:
    run(f"fail closed: {nm}", base, idle_runs, expect={"controls.config_valid": False, "dispatch_ok": False}, **kw, errfrag=frag)
run("API failure: incomplete, never dispatch", base, runs, fail=["issues/comments?since="], expect={"complete": False, "dispatch_ok": False})
run("unknown run status counts as active", base, {101: "completed", 102: "completed"}, fail=["actions/runs/103"],
    expect={"active_reservations.0.run_status": "unknown", "complete": False, "dispatch_ok": False})

# Artifact name: carries every dispatch-critical field, only safe characters
sys.path.insert(0, os.path.join(ROOT, ".github/claude-status"))
import verify as V
def artifact_name(status):
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump(status, f)
    r = subprocess.run(["bash", os.path.join(ROOT, ".github/claude-status/artifact-name.sh"), f.name], capture_output=True, text=True)
    os.unlink(f.name)
    return r.returncode, r.stdout.strip()
run("idle, valid: status for the artifact name", base, idle_runs, expect={"dispatch_ok": True})
rc, nm = artifact_name(LAST)
m = V.NAME.match(nm)
check(rc == 0 and m and m["run"] == "99" and m["att"] == "1" and m["lim"] == "6" and m["used"] == "3" and m["rem"] == "3"
      and (m["idle"], m["cfg"], m["cmp"], m["stop"], m["ok"]) == ("1", "1", "1", "0", "1") and re.fullmatch(r"[A-Za-z0-9_.-]+", nm) and len(nm) < 200,
      f"artifact name encodes run, attempt, time, limit, usage and all flags with safe characters: {nm}")
bad = dict(LAST); bad["usage"] = {**LAST["usage"], "limit": 7}
check(artifact_name(bad)[0] != 0, "artifact name builder refuses out-of-format values (fails the run, no artifact)")

# Workflow and verifier agree
wsteps = [st.get("name") for st in job["steps"]]
check(wsteps == V.STEPS, f"verifier's expected steps are the workflow's steps: {wsteps}")
up = next(st for st in job["steps"] if st.get("name") == "Publish status artifact")
check(up["uses"] == "actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9" and up["with"]["retention-days"] == 1
      and up["with"]["overwrite"] is False and up["with"]["if-no-files-found"] == "error" and "actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9" in gate_src,
      "artifact: same pinned official upload action as the bridge, immutable, kept 1 day")
check(job["permissions"] == {"actions": "read", "issues": "write"}, "no new permissions for the artifact")

# Connector-compatible verification (reference verify.py) against spoofing and ambiguity
SHA = "c" * 40
WF_TEXT = wf_src
other_files = {f".github/workflows/{n}": text(f".github/workflows/{n}") for n in ("claude.yml", "ci.yml", "claude-runner-check.yml", "claude-security-selftest.yml")}
now = NOW
at = (now - dt.timedelta(minutes=20)).replace(microsecond=0)
NAMEOK = lambda run=500, **kw: "claude-status-v1_run-%d_att-1_at-%s_lim-%s_used-%s_rem-%s_idle-%s_cfg-1_cmp-1_stop-%s_ok-%s" % (
    run, kw.get("at", at).strftime("%Y%m%dT%H%M%SZ"), kw.get("lim", "6"), kw.get("used", "3"), kw.get("rem", "3"),
    kw.get("idle", "1"), kw.get("stop", "0"), kw.get("ok", "1"))
RUN = lambda i, st="completed", c="success": {"id": i, "status": st, "conclusion": c}
RID = V.REPOSITORY_ID
def art(run=500, name=None, branch="main", sha=SHA, repo=RID, head_repo=RID, created=None, expired=False):
    return {"name": name or NAMEOK(run), "created_at": (created or at + dt.timedelta(seconds=40)).strftime("%Y-%m-%dT%H:%M:%SZ"), "expired": expired,
            "workflow_run": {"id": run, "repository_id": repo, "head_repository_id": head_repo, "head_branch": branch, "head_sha": sha}}
def jobs(names=V.STEPS, concl="success", job="status", extra=()):
    st = [{"name": "Set up job", "conclusion": "success"}] + [{"name": n, "conclusion": concl if n == "Compute status" else "success"} for n in names] + \
         [{"name": "Post Check out trusted commit", "conclusion": "success"}, {"name": "Complete job", "conclusion": "success"}]
    return [{"name": job, "conclusion": "success" if concl == "success" else "failure", "steps": st}] + list(extra)
SCRIPTS = {q: text(q) for q in V.APPROVED_PATHS[1:]}
APPROVED = {V.WORKFLOW: WF_TEXT, **SCRIPTS}
def vcase(name, expect_ok, runs=None, arts=None, jb=None, files=None, approved=None, now_=None, why=None, resv=(), used=()):
    runs = runs if runs is not None else [RUN(500)]
    arts = arts if arts is not None else {500: [art()]}
    jb = jb if jb is not None else {(r["id"] if isinstance(r, dict) else r): jobs() for r in runs}
    files = {**SCRIPTS, **(files if files is not None else {V.WORKFLOW: WF_TEXT, **other_files})}
    ok, reason = V.verify(SHA, list(runs), arts, jb, files, approved if approved is not None else APPROVED, now_ or now,
                          reservations_at=resv, used_status_runs=used)
    check(ok == expect_ok and (why is None or why in reason), f"verify: {name} -> {ok}: {reason}")
vcase("genuine scheduled run on main", True)
vcase("latest of two genuine runs is used", True, runs=[RUN(500), RUN(501)], arts={500: [art(500, created=at)], 501: [art(501)]})
vcase("no scheduled run for the current main commit (manual runs are not accepted)", False, runs=[], why="no scheduled run")
# 1. never fall back to an older artifact
old_ok = {500: [art(500)]}
vcase("newest run failed: no fallback to the older good artifact", False, runs=[RUN(500), RUN(501, "completed", "failure")], arts=old_ok, why="newest scheduled run 501")
vcase("newest run still in progress: no fallback", False, runs=[RUN(500), RUN(501, "in_progress", None)], arts=old_ok, why="newest scheduled run 501")
vcase("newest run queued: no fallback", False, runs=[RUN(500), RUN(501, "queued", None)], arts=old_ok, why="newest scheduled run 501")
vcase("newest run succeeded but published no artifact: no fallback", False, runs=[RUN(500), RUN(501)], arts=old_ok, why="0 status artifacts")
vcase("run status not provided by the lookup: fail closed", False, runs=[500], why="None/None")
vcase("newest decided by run id, not list order", False, runs=[RUN(501, "completed", "failure"), RUN(500)], arts=old_ok, why="newest scheduled run 501")
# 2. non-negative age
vcase("status time in the future: rejected", False, arts={500: [art(name=NAMEOK(at=now + dt.timedelta(minutes=5)), created=now + dt.timedelta(minutes=5, seconds=30))]}, why="future-dated")
vcase("artifact created in the future: rejected", False, now_=at + dt.timedelta(seconds=10), why="future-dated")
vcase("status exactly 75 minutes old: still accepted (boundary)", True, now_=at + dt.timedelta(minutes=75))
vcase("status 75 minutes and 1 second old: rejected", False, now_=at + dt.timedelta(minutes=75, seconds=1), why="stale")
# 3. repository identity is the known id
vcase("both ids equal but not this repository (1478496303)", False, arts={500: [art(repo=99, head_repo=99)]}, why="does not match")
vcase("head repository id missing", False, arts={500: [art(head_repo=None)]}, why="does not match")
# 4. allowance arithmetic and reuse
vcase("rem inconsistent with lim - used", False, arts={500: [art(name=NAMEOK(lim="6", used="5", rem="3"))]}, why="arithmetic")
vcase("rem claims allowance when used exceeds a lowered limit", False, arts={500: [art(name=NAMEOK(lim="2", used="4", rem="1"))]}, why="arithmetic")
vcase("consistent and exactly one slot left: accepted", True, arts={500: [art(name=NAMEOK(lim="6", used="5", rem="1"))]})
vcase("no slot left even though ok-1 is claimed", False, arts={500: [art(name=NAMEOK(lim="6", used="6", rem="0"))]}, why="does not allow")
vcase("a task was reserved after this status was taken", False, resv=[(at + dt.timedelta(minutes=2)).strftime("%Y-%m-%dT%H:%M:%SZ")], why="reservation")
vcase("a reservation at the same second as the status counts as after", False, resv=[at.strftime("%Y-%m-%dT%H:%M:%SZ")], why="reservation")
vcase("only earlier reservations: accepted", True, resv=[(at - dt.timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%SZ")])
vcase("status already used for a dispatch: single use", False, used=[500], why="already used")
vcase("status workflow at this commit differs from the approved version", False, approved={**APPROVED, V.WORKFLOW: WF_TEXT + "#"}, why="not the approved version")
vcase("status script at this commit differs from the approved version", False, files={V.WORKFLOW: WF_TEXT, **other_files, ".github/claude-status/status.sh": "echo fake"}, why="status.sh")
vcase("another workflow could produce status artifacts", False, files={V.WORKFLOW: WF_TEXT, ".github/workflows/x.yml": "name: " + V.PREFIX}, why="ambiguous")
vcase("another workflow is also scheduled (could fake the name at run time)", False,
      files={V.WORKFLOW: WF_TEXT, **other_files, ".github/workflows/x.yml": "on:\n  schedule:\n    - cron: '0 * * * *'\njobs: {}\n"}, why="scheduled workflows")
vcase("an unparsable workflow file at this commit", False, files={V.WORKFLOW: WF_TEXT, **other_files, ".github/workflows/x.yml": "on: [\n"}, why="cannot parse")
vcase("the status workflow is missing at this commit", False, files=dict(other_files), why="not the approved version")
vcase("artifact from a branch other than main", False, arts={500: [art(branch="claude/x")]}, why="does not match")
vcase("artifact for another commit", False, arts={500: [art(sha="d" * 40)]}, why="does not match")
vcase("artifact from a fork", False, arts={500: [art(head_repo=2)]}, why="does not match")
vcase("name claims another run id", False, arts={500: [art(name=NAMEOK(run=501))]}, why="does not match")
vcase("two status artifacts in one run", False, arts={500: [art(), art()]}, why="needs exactly 1")
vcase("malformed name (extra field)", False, arts={500: [art(name=NAMEOK() + "_x-1")]}, why="exact status format")
vcase("different job name", False, jb={500: jobs(job="build")}, why="exactly one successful")
vcase("extra job in the run", False, jb={500: jobs(extra=[{"name": "other", "conclusion": "success", "steps": []}])}, why="exactly one successful")
vcase("different steps", False, jb={500: jobs(names=["Compute status", "Publish status artifact", "Update the status comment (Issue 12)"])}, why="steps differ")
vcase("a step failed", False, jb={500: jobs(concl="failure")}, why="exactly one successful")
vcase("stale (older than 75 minutes)", False, now_=now + dt.timedelta(minutes=60), why="stale")
vcase("artifact uploaded long after the status time", False, arts={500: [art(created=at + dt.timedelta(minutes=30))]},
      now_=at + dt.timedelta(minutes=40), why="inconsistent")
vcase("expired artifact", False, arts={500: [art(expired=True)]}, why="expired")
vcase("busy", False, arts={500: [art(name=NAMEOK(idle="0", ok="0"))]}, why="does not allow")
vcase("stopped", False, arts={500: [art(name=NAMEOK(stop="1", ok="0"))]}, why="does not allow")

print(f"--- {F} failure(s)")
sys.exit(1 if F else 0)
