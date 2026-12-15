#!/usr/bin/env python3
"""Tests for the read-only automation status (.github/workflows/claude-status.yml + .github/claude-status/status.sh).
Runs the real status.sh against a stub `gh` (fixtures, real jq), and checks parity with the bridge gate and the
workflow's least-privilege shape. Usage: status-tests.py <repo-root>"""
import datetime as dt
import json
import os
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
             "<!-- claude-reservation:v1 source=", "date -u -d '24 hours ago' +%Y-%m-%dT%H:%M:%SZ", "issues/comments?since=$since&per_page=100",
             '[[ "$DAILY_LIMIT" =~ ^[0-9]+$ ]] || DAILY_LIMIT=6']:
    probe = frag.replace("DAILY_LIMIT", "limit").replace('"$limit"', '"$limit"') if "=~" in frag else frag
    in_status = probe in status_src or frag.replace('[[ "$DAILY_LIMIT" =~ ^[0-9]+$ ]] || DAILY_LIMIT=6', '[[ "$limit" =~ ^[0-9]+$ ]] || limit=6') in status_src
    check(frag in gate_src and in_status, f"parity: same reservation rule as the gate: {frag[:60]}")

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
             "DISPATCH_LOGIN": "myavspace-cmyk", "HEAD_SHA": "a" * 40}
        r = subprocess.run(["bash", os.path.join(ROOT, ".github/claude-status/status.sh")], env=e, capture_output=True, text=True)
        if r.returncode:
            check(False, f"{name}: exit {r.returncode} {r.stderr[:200]}")
            return
        s = json.loads(r.stdout)
        bad = [f"{k}={s_get(s, k)!r} (want {v!r})" for k, v in expect.items() if s_get(s, k) != v]
        if errfrag and not any(errfrag in e for e in s["controls"]["config_errors"]):
            bad.append(f"config_errors {s['controls']['config_errors']} lacks {errfrag!r}")
        check(not bad, f"{name}" + (": " + "; ".join(bad) if bad else ""))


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
run("invalid limit: effective 6 like the gate, but configuration invalid so no dispatch", base, idle_runs, limit="abc",
    expect={"controls.daily_task_limit": 6, "controls.daily_task_limit_raw": "abc", "controls.config_valid": False, "dispatch_ok": False})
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

print(f"--- {F} failure(s)")
sys.exit(1 if F else 0)
