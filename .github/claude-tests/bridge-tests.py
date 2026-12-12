#!/usr/bin/env python3
"""Tests for the ChatGPT-Claude coordination bridge, using the REAL step scripts from .github/workflows/claude.yml.

* The trigger gate (the claude job's `if:`) is checked statically: allowlisted issue, allowlisted comment source app,
  explicit task marker, coordinators only, and ChatGPT's connector NOT enabled by default.
* "Still wanted?" runs under `bash -e` against a stubbed `gh` that serves fixture JSON (filtered with the real jq):
  live re-verification of actor, user type, source app, issue, markers; deduplication by source; the daily cap; fail
  closed when a check cannot complete; label tasks.
* The report step runs with fixture outputs: the machine-readable report must be valid JSON matching
  docs/bridge/claude-report.schema.json, and the comment must never be able to trigger another run.
No network, no credentials. Usage: bridge-tests.py <repo-root>"""
import json
import os
import re
import subprocess
import sys
import tempfile

import yaml

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
WF = yaml.safe_load(open(os.path.join(ROOT, ".github/workflows/claude.yml")))
J = WF["jobs"]
SCHEMA = json.load(open(os.path.join(ROOT, "docs/bridge/claude-report.schema.json")))
F = 0


def check(c, m):
    global F
    print(("PASS: " if c else "FAIL: ") + m)
    F += 0 if c else 1


# ---------------------------------------------------------------- static gate
gate = J["claude"]["if"]
check("contains(github.event.comment.body, '<!-- claude-task:v1 -->')" in gate, "gate: explicit task marker required")
check("startsWith(github.event.comment.body, '@claude')" in gate, "gate: comment must start with @claude")
check("!contains(github.event.comment.body, '<!-- no-claude -->')" in gate, "gate: no-claude marker always wins")
check("contains(fromJSON(vars.CLAUDE_TASK_ISSUES || '[12]'), github.event.issue.number)" in gate, "gate: allowlisted issue (default #12)")
check("contains(fromJSON(vars.CLAUDE_COMMENT_APPS || '[\"claude\",\"\"]'), github.event.comment.performed_via_github_app.slug || '')" in gate,
      "gate: allowlisted source app; default excludes chatgpt-codex-connector (bridge off until the owner sets the variable)")
check("github.event.comment.user.type != 'Bot'" in gate and "!github.event.issue.pull_request" in gate, "gate: no bots, no PR comments")
check(gate.count("vars.CLAUDE_COORDINATORS") == 2, "gate: actor and triggering actor are coordinators")
check(J["claude"]["concurrency"] == {"group": "claude-engineering", "cancel-in-progress": False}, "one task at a time")

# No untrusted event text is ever interpolated into a shell script.
UNTRUSTED = re.compile(r"\$\{\{\s*github\.event\.(comment\.body|issue\.body|issue\.title|pull_request\.(title|body|head\.ref)|label\.description)")
bad = [(j, s.get("name") or s.get("id")) for j, job in J.items() for s in job["steps"] if UNTRUSTED.search(s.get("run", ""))]
check(not bad, f"no comment/issue text is interpolated into any run script {bad or ''}")

# ---------------------------------------------------------------- gh stub
STUB = r'''#!/usr/bin/env python3
import json, os, subprocess, sys
a = sys.argv[1:]
fx = json.load(open(os.environ["GH_FIX"]))
open(os.environ["GH_FIX"] + ".log", "a").write(json.dumps(a) + "\n")
path = next((x for x in a[1:] if x.startswith("repos/")), "")
for rule in fx:
    if rule["match"] in path:
        if rule.get("code", 0):
            sys.stderr.write("HTTP 500\n"); sys.exit(rule["code"])
        data = rule["data"]
        if "--jq" in a:
            out = subprocess.run(["jq", "-r", a[a.index("--jq") + 1]], input=json.dumps(data), capture_output=True, text=True)
            sys.stdout.write(out.stdout); sys.exit(out.returncode)
        sys.stdout.write(json.dumps(data)); sys.exit(0)
sys.stderr.write("HTTP 404: Not Found\n"); sys.exit(1)
'''
tmp = tempfile.mkdtemp()
bindir = os.path.join(tmp, "bin")
os.makedirs(bindir)
open(os.path.join(bindir, "gh"), "w").write(STUB)
os.chmod(os.path.join(bindir, "gh"), 0o755)


def run_step(step, env, fixtures, exprs=None):
    script = step["run"]
    for k, v in (exprs or {}).items():
        script = script.replace("${{ " + k + " }}", v)
    assert "${{" not in script, script
    fx = os.path.join(tmp, "fx.json")
    json.dump(fixtures, open(fx, "w"))
    out = os.path.join(tmp, "out")
    open(out, "w").close()
    f = os.path.join(tmp, "s.sh")
    open(f, "w").write(script)
    e = {**os.environ, "PATH": bindir + ":" + os.environ["PATH"], "RUNNER_TEMP": tmp, "GITHUB_OUTPUT": out, "GH_FIX": fx, **env}
    r = subprocess.run(["bash", "-e", f], env=e, capture_output=True, text=True)
    o = {}
    for line in open(out):
        if "=" in line:
            k, v = line.rstrip("\n").split("=", 1)
            o[k] = v
    log = [json.loads(l) for l in open(fx + ".log")] if os.path.exists(fx + ".log") else []
    if os.path.exists(fx + ".log"):
        os.remove(fx + ".log")
    return r, o, log


wanted = next(s for s in J["claude"]["steps"] if s.get("id") == "wanted")
BASE_ENV = {"GH_TOKEN": "x", "REPO": "o/r", "EVENT": "issue_comment", "COMMENT_ID": "111", "ISSUE": "12", "RUN_ID": "900",
            "COORDINATORS": '["myavspace-cmyk"]', "APPS": '["claude",""]', "ISSUES": "[12]", "DAILY_LIMIT": "6"}
TASK = "@claude Do the thing.\n<!-- claude-task:v1 -->"


def comment(body=TASK, login="myavspace-cmyk", utype="User", app="chatgpt-codex-connector", cid=111):
    return {"id": cid, "body": body, "user": {"login": login, "type": utype},
            "performed_via_github_app": ({"slug": app} if app else None)}


def report_body(source, started):
    return f"**Claude run finished** ... <!-- no-claude --> <!-- claude-report:v1 source={source} started={started} -->"


LABEL_EVENTS = []


def label_event(login="myavspace-cmyk", utype="User", app=None, label="claude-task"):
    return {"event": "labeled", "label": {"name": label}, "actor": {"login": login, "type": utype},
            "performed_via_github_app": ({"slug": app} if app else None)}


def fixtures(c, issue_reports=(), recent=(), fail=()):
    fx = []
    for m in fail:
        fx.append({"match": m, "code": 1})
    if c is not None:
        fx.append({"match": "issues/comments/111", "data": c})
    fx.append({"match": "issues/12/comments", "data": [{"user": {"login": "github-actions[bot]"}, "body": b} for b in issue_reports]
               + [{"user": {"login": "myavspace-cmyk"}, "body": report_body("comment:111", "true")}]})  # a human pasting the marker never counts
    fx.append({"match": "issues/comments?since=", "data": [{"user": {"login": "github-actions[bot]"}, "body": b} for b in recent]
               + [{"user": {"login": "myavspace-cmyk"}, "body": report_body("comment:1", "true")} for _ in range(10)]})
    fx.append({"match": "issues/12/labels", "data": [{"name": "claude-task"}]})
    fx.append({"match": "issues/12/events", "data": LABEL_EVENTS})
    return fx


def case(name, env, fx, go, skip="", extra=None):
    r, o, log = run_step(wanted, {**BASE_ENV, **env}, fx)
    ok = r.returncode == 0 and o.get("go") == go and o.get("skip", "") == skip and all(o.get(k) == v for k, v in (extra or {}).items())
    check(ok, f"wanted: {name} -> go={o.get('go')} skip={o.get('skip')!r}" + ("" if ok else f" | {r.stderr[-300:]} {o}"))


ON = {"APPS": '["claude","","chatgpt-codex-connector"]'}
case("ChatGPT task while the bridge is off (default apps)", {}, fixtures(comment()), "false", "not_authorized")
case("ChatGPT task with the bridge enabled", ON, fixtures(comment()), "true", "",
     {"source": "comment:111", "app": "chatgpt-codex-connector"})
case("founder posting directly (no app)", {}, fixtures(comment(app=None)), "true", "", {"app": ""})
case("Claude maintainer session (claude app)", {}, fixtures(comment(app="claude")), "true")
case("another app acting for the owner", ON, fixtures(comment(app="some-other-app")), "false", "not_authorized")
case("non-coordinator", ON, fixtures(comment(login="someone-else")), "false", "not_authorized")
case("bot account", ON, fixtures(comment(utype="Bot")), "false", "not_authorized")
case("issue not allowlisted", {**ON, "ISSUE": "99"}, fixtures(comment()), "false", "not_authorized")
case("task marker missing", ON, fixtures(comment(body="@claude Do the thing.")), "false", "not_authorized")
case("no-claude marker present", ON, fixtures(comment(body=TASK + " <!-- no-claude -->")), "false", "not_authorized")
case("does not start with @claude", ON, fixtures(comment(body="Please @claude do it <!-- claude-task:v1 -->")), "false", "not_authorized")
case("comment deleted before the run started", ON, fixtures(None), "false", "gone")
case("duplicate: a report for this comment exists", ON, fixtures(comment(), issue_reports=[report_body("comment:111", "true")]), "false", "duplicate")
case("duplicate check is exact (comment:1111 is a different task)", ON, fixtures(comment(), issue_reports=[report_body("comment:1111", "true")]), "true")
case("daily limit reached (6 started)", ON, fixtures(comment(), recent=[report_body(f"comment:{i}", "true") for i in range(6)]), "false", "daily_limit")
case("under the daily limit (5 started, 3 skipped)", ON, fixtures(comment(), recent=[report_body(f"comment:{i}", "true") for i in range(5)]
     + [report_body(f"comment:{i}", "false") for i in range(3)]), "true")
case("invalid limit value falls back to 6", {**ON, "DAILY_LIMIT": "lots"}, fixtures(comment(), recent=[report_body(f"c:{i}", "true") for i in range(6)]), "false", "daily_limit")
case("dedup check cannot complete: fail closed", ON, fixtures(comment(), fail=["issues/12/comments"]), "false", "check_failed")
case("daily-cap check cannot complete: fail closed", ON, fixtures(comment(), fail=["issues/comments?since="]), "false", "check_failed")
LBL = {"EVENT": "issues", "COMMENT_ID": ""}
LABEL_EVENTS[:] = [label_event()]
case("label task applied by the founder", LBL, fixtures(None), "true", "", {"source": "label:12:run-900"})
case("label task re-run after it reported", LBL, fixtures(None, issue_reports=[report_body("label:12:run-900", "true")]), "false", "duplicate")
LABEL_EVENTS[:] = [label_event(), label_event(app="chatgpt-codex-connector")]
case("label applied through ChatGPT while the bridge is off (latest event counts)", LBL, fixtures(None), "false", "not_authorized")
case("label applied through ChatGPT with the bridge enabled", {**LBL, **ON}, fixtures(None), "true", "", {"app": "chatgpt-codex-connector"})
LABEL_EVENTS[:] = [label_event(app="some-other-app")]
case("label applied through another app", {**LBL, **ON}, fixtures(None), "false", "not_authorized")
LABEL_EVENTS[:] = [label_event(login="someone-else")]
case("label applied by a non-coordinator", {**LBL, **ON}, fixtures(None), "false", "not_authorized")
LABEL_EVENTS[:] = [label_event()]
case("label events cannot be read: fail closed", LBL, fixtures(None, fail=["issues/12/events"]), "false", "check_failed")

# The comment body is data only: shell metacharacters in it are never executed.
marker = os.path.join(tmp, "PWNED")
evil = f'@claude $(touch {marker}) `touch {marker}` "; touch {marker}; " <!-- claude-task:v1 -->'
case("hostile comment body", ON, fixtures(comment(body=evil)), "true")
check(not os.path.exists(marker), "hostile comment body was not executed")

# ---------------------------------------------------------------- report step
rep = J["report"]["steps"][0]
REP_ENV = {"GH_TOKEN": "x", "REPO": "o/r", "NUMBER": "12", "RUN_URL": "https://github.com/o/r/actions/runs/900", "RULES": "success",
           "SANDBOX": "success", "CLAUDE": "success", "CHANGED": "true", "EXPORT_NOTE": "", "EXPORT_STATUS": "exported",
           "PATCH": "success", "REASON": "", "INSTALL": "success", "TYPECHECK": "success", "BUILD": "success",
           "BRANCH": "claude/issue-12-run-900", "SHA": "a" * 40, "PR_URL": "https://github.com/o/r/pull/30", "PR_NOTE": "",
           "FILES": "README.md,src/app/page.tsx", "WANTED": "true", "SKIP": "", "SOURCE": "comment:111",
           "SOURCE_APP": "chatgpt-codex-connector", "TURNS": "9", "COST": "0.2763", "DURATION": "13012", "RUN_ID": "900", "RUN_ATTEMPT": "1"}


def validate(doc, schema):
    """Minimal JSON-schema check for the subset used by claude-report.schema.json."""
    errs = []
    def v(x, s, p):
        t = s.get("type")
        types = t if isinstance(t, list) else [t] if t else []
        pytypes = {"string": str, "integer": int, "number": (int, float), "boolean": bool, "object": dict, "array": list, "null": type(None)}
        if types and not any(isinstance(x, pytypes[k]) and not (k in ("integer", "number") and isinstance(x, bool)) for k in types):
            errs.append(f"{p}: {type(x).__name__} not {types}")
            return
        if "enum" in s and x not in s["enum"]:
            errs.append(f"{p}: {x!r} not in enum")
        if "const" in s and x != s["const"]:
            errs.append(f"{p}: != const")
        if "pattern" in s and isinstance(x, str) and not re.search(s["pattern"], x):
            errs.append(f"{p}: pattern")
        if isinstance(x, dict):
            for k in s.get("required", []):
                if k not in x:
                    errs.append(f"{p}.{k}: missing")
            if s.get("additionalProperties") is False:
                for k in x:
                    if k not in s.get("properties", {}):
                        errs.append(f"{p}.{k}: unexpected")
            for k, sub in s.get("properties", {}).items():
                if k in x:
                    v(x[k], sub, f"{p}.{k}")
        if isinstance(x, list) and "items" in s:
            for i, it in enumerate(x):
                v(it, s["items"], f"{p}[{i}]")
    v(doc, schema, "$")
    return errs


def report(name, env, expect_status, started, more=None):
    r, _, log = run_step(rep, {**REP_ENV, **env}, [{"match": "issues/12/comments", "data": {}}])
    body = next((x.split("=", 1)[1] for call in log for x in call if x.startswith("body=")), "")
    m = re.search(r"```json\n(.*?)\n\s*```", body, re.S)
    doc = None
    try:
        doc = json.loads(re.sub(r"^ +", "", m.group(1), flags=re.M)) if m else None
    except ValueError:
        pass
    errs = validate(doc, SCHEMA) if doc is not None else ["no JSON block"]
    ok = (r.returncode == 0 and doc is not None and not errs and doc["status"] == expect_status
          and f"started={started} -->" in body and "<!-- no-claude -->" in body and not body.lstrip().startswith("@claude")
          and f"<!-- claude-report:v1 source={env.get('SOURCE', REP_ENV['SOURCE'])} started={started} -->" in body
          and all(f(doc) for f in (more or [])))
    check(ok, f"report: {name} -> status={doc and doc.get('status')} started={started}" + ("" if ok else f" | {errs} {r.stderr[-300:]}"))
    return doc


d = report("draft PR opened", {}, "draft_pr_opened", "true",
           [lambda d: d["usage"] == {"turns": 9, "reported_cost_usd": 0.2763, "duration_ms": 13012, "billing": "subscription"},
            lambda d: d["changed_files"] == ["README.md", "src/app/page.tsx"], lambda d: d["next_action"] == "chatgpt_review_draft_pr",
            lambda d: d["source_app"] == "chatgpt-codex-connector" and d["issue"] == 12 and d["run_id"] == 900])
report("no changes", {"EXPORT_STATUS": "empty", "CHANGED": "false", "PATCH": "not run", "BRANCH": "", "SHA": "", "PR_URL": "",
                      "FILES": "", "EXPORT_NOTE": "no file changes"}, "no_changes", "true", [lambda d: d["blockers"] == []])
report("export failed (reason with quotes and backticks stays valid JSON)",
       {"EXPORT_STATUS": "failed", "EXPORT_NOTE": 'export failed (exit 1): "bad" `x` $(y) \\ end', "PATCH": "not run",
        "BRANCH": "", "SHA": "", "PR_URL": "", "FILES": ""}, "export_failed", "true",
       [lambda d: d["blockers"] == ['export failed (exit 1): "bad" `x` $(y) \\ end']])
report("patch rejected", {"PATCH": "failure", "REASON": "REJECT protected directory: .github/x", "BRANCH": "", "SHA": "", "PR_URL": "", "FILES": ""},
       "rejected", "true", [lambda d: d["next_action"] == "chatgpt_triage"])
report("PR could not be opened", {"PR_URL": "", "PR_NOTE": "could not open the draft PR: HTTP 403"}, "publish_failed", "true")
report("Claude step failed", {"CLAUDE": "failure", "EXPORT_STATUS": "", "PATCH": "not run", "BRANCH": "", "SHA": "", "PR_URL": "", "FILES": ""},
       "claude_failed", "true")
report("rules missing", {"RULES": "failure", "CLAUDE": "skipped", "EXPORT_STATUS": "", "PATCH": "not run", "BRANCH": "", "SHA": "",
                         "PR_URL": "", "FILES": "", "TURNS": "", "COST": "", "DURATION": ""}, "did_not_start", "false",
       [lambda d: d["usage"]["turns"] is None])
report("duplicate skipped", {"WANTED": "false", "SKIP": "duplicate", "RULES": "", "SANDBOX": "", "CLAUDE": "", "EXPORT_STATUS": "",
                             "PATCH": "not run", "BRANCH": "", "SHA": "", "PR_URL": "", "FILES": "", "TURNS": "", "COST": "", "DURATION": ""},
       "skipped_duplicate", "false", [lambda d: d["next_action"] == "none"])
report("daily limit skipped", {"WANTED": "false", "SKIP": "daily_limit", "RULES": "", "SANDBOX": "", "CLAUDE": "", "EXPORT_STATUS": "",
                               "PATCH": "not run", "BRANCH": "", "SHA": "", "PR_URL": "", "FILES": "", "TURNS": "", "COST": "", "DURATION": ""},
       "skipped_daily_limit", "false")
report("non-numeric usage is dropped, not injected", {"TURNS": "9; rm -rf /", "COST": "$(x)", "DURATION": "1e9"}, "draft_pr_opened", "true",
       [lambda d: d["usage"]["turns"] is None and d["usage"]["reported_cost_usd"] is None and d["usage"]["duration_ms"] is None])

# Report job condition: posts for started tasks and for duplicate/limit skips only.
cond = J["report"]["if"]
check("needs.claude.outputs.skip == 'duplicate'" in cond and "needs.claude.outputs.skip == 'daily_limit'" in cond
      and "not_authorized" not in cond and "gone" not in cond, "report posts for started tasks and duplicate/limit skips; never for unauthorized comments")

# Usage step: numbers only.
use = next(s for s in J["claude"]["steps"] if s.get("id") == "usage")["run"]
check('=~ ^[0-9]+(\\.[0-9]+)?$' in use and "exit 0" in use, "usage step keeps numeric values only and never fails the job")

print(f"--- {F} failure(s)")
sys.exit(1 if F else 0)
