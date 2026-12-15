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
TRIG = WF.get("on", WF.get(True))
check(set(TRIG) == {"issue_comment"} and TRIG["issue_comment"] == {"types": ["created"]}, "trigger: new issue comments only (label path removed)")
check("label" not in gate and "github.event_name == 'issues'" not in gate, "gate: no label path")
check("contains(github.event.comment.body, '<!-- claude-task:v1 -->')" in gate, "gate: explicit task marker required")
check("startsWith(github.event.comment.body, '@claude')" in gate, "gate: comment must start with @claude")
check("!contains(github.event.comment.body, '<!-- no-claude -->')" in gate, "gate: no-claude marker always wins")
check("contains(fromJSON(vars.CLAUDE_TASK_ISSUES || '[12]'), github.event.issue.number)" in gate, "gate: allowlisted issue (default #12)")
check("contains(fromJSON(vars.CLAUDE_COMMENT_APPS || '[\"\"]'), github.event.comment.performed_via_github_app.slug || '')" in gate,
      "gate: allowlisted source app; default = posted directly only (no ChatGPT connector, no claude app)")
check("github.event.comment.user.type != 'Bot'" in gate and "!github.event.issue.pull_request" in gate, "gate: no bots, no PR comments")
check(gate.count("vars.CLAUDE_COORDINATORS") == 2, "gate: actor and triggering actor are coordinators")
check(J["claude"]["concurrency"] == {"group": "claude-engineering", "cancel-in-progress": False}, "authorization and reservation run inside the serialized claude job")
steps = J["claude"]["steps"]
check(steps[0].get("id") == "wanted" and all("if" in st and "steps.wanted.outputs.go == 'true'" in st["if"] for st in steps[1:2]),
      "authorize-and-reserve is the first step; the checkout and everything after depend on it")
claude_action = next(st for st in steps if str(st.get("uses", "")).startswith("anthropics/claude-code-action"))
check("label_trigger" not in claude_action["with"], "action has no label trigger")

UNTRUSTED = re.compile(r"\$\{\{\s*github\.event\.(comment\.body|issue\.body|issue\.title|pull_request\.(title|body|head\.ref)|label\.description)")
bad = [(j, st.get("name") or st.get("id")) for j, job in J.items() for st in job["steps"] if UNTRUSTED.search(st.get("run", ""))]
check(not bad, f"no comment/issue text is interpolated into any run script {bad or ''}")

# Requeue: only re-runs runs whose claude job was cancelled before any step ran (never failed or finished runs).
rq = J["requeue"]["steps"][0]["run"]
check('status=cancelled' in rq and '"cancelled 0"' in rq and "exit 0" in rq and "rerun" in rq and "rerun-failed" not in rq,
      "requeue re-runs at most one run that never started; no automatic retries of failed or finished runs")

# ---------------------------------------------------------------- stateful gh stub
STUB = r"""#!/usr/bin/env python3
import json, os, subprocess, sys
a = sys.argv[1:]
st = json.load(open(os.environ["GH_STATE"]))
open(os.environ["GH_STATE"] + ".log", "a").write(json.dumps(a) + "\n")
path = next((x for x in a[1:] if x.startswith("repos/")), "")
is_post = "-X" in a and "POST" in a
for m in st.get("fail", []):
    if (m.startswith("POST:") and is_post and path.startswith(m[5:])) or (not m.startswith("POST:") and not is_post and m in path):
        sys.stderr.write("HTTP 500\n"); sys.exit(1)
if is_post:
    body = next(x.split("=", 1)[1] for x in a if x.startswith("body="))
    st["comments"].append({"id": 900000 + len(st["comments"]), "user": {"login": "github-actions[bot]", "type": "Bot"},
                            "performed_via_github_app": {"slug": "github-actions"}, "body": body, "issue": int(path.split("/")[4])})
    json.dump(st, open(os.environ["GH_STATE"], "w")); sys.exit(0)
if "/issues/comments/" in path:
    c = st.get("comment")
    if c is None: sys.stderr.write("HTTP 404\n"); sys.exit(1)
    data = c
elif path.endswith("/comments?per_page=100") and "/issues/" in path:
    n = int(path.split("/")[4]); data = [c for c in st["comments"] if c.get("issue") == n]
elif "issues/comments?since=" in path:
    data = st["comments"]
elif "/pulls?state=open&head=" in path:
    data = [p for p in st.get("pulls", []) if p["head"]["ref"] == path.split(":", 1)[1]]
elif "/git/trees/" in path:
    data = {"tree": [{"path": ".github", "type": "tree", "sha": st.get("trees", {}).get(path.rsplit("/", 1)[1], "t-main")}]}
else:
    sys.stderr.write("HTTP 404\n"); sys.exit(1)
if "--jq" in a:
    out = subprocess.run(["jq", "-r", a[a.index("--jq") + 1]], input=json.dumps(data), capture_output=True, text=True)
    sys.stdout.write(out.stdout); sys.exit(out.returncode)
sys.stdout.write(json.dumps(data))
"""
tmp = tempfile.mkdtemp()
bindir = os.path.join(tmp, "bin")
os.makedirs(bindir)
open(os.path.join(bindir, "gh"), "w").write(STUB)
os.chmod(os.path.join(bindir, "gh"), 0o755)
STATE = os.path.join(tmp, "state.json")


def run_step(step, env, exprs=None):
    script = step["run"]
    for k, v in (exprs or {}).items():
        script = script.replace("${{ " + k + " }}", v)
    assert "${{" not in script, script
    out = os.path.join(tmp, "out")
    open(out, "w").close()
    f = os.path.join(tmp, "s.sh")
    open(f, "w").write(script)
    e = {**os.environ, "PATH": bindir + ":" + os.environ["PATH"], "RUNNER_TEMP": tmp, "GITHUB_OUTPUT": out, "GH_STATE": STATE, **env}
    r = subprocess.run(["bash", "-e", f], env=e, capture_output=True, text=True)
    o = {}
    for line in open(out):
        if "=" in line:
            k, v = line.rstrip("\n").split("=", 1)
            o[k] = v
    log = [json.loads(l) for l in open(STATE + ".log")] if os.path.exists(STATE + ".log") else []
    if os.path.exists(STATE + ".log"):
        os.remove(STATE + ".log")
    return r, o, log


wanted = J["claude"]["steps"][0]
TASK = "@claude Do the thing.\n<!-- claude-task:v1 -->"
BASE_ENV = {"GH_TOKEN": "x", "REPO": "o/r", "COMMENT_ID": "111", "ISSUE": "12", "RUN_ID": "900", "RUN_ATTEMPT": "1",
            "EVENT_BODY": TASK, "EVENT_LOGIN": "myavspace-cmyk",
            "COORDINATORS": '["myavspace-cmyk"]', "APPS": '[""]', "ISSUES": "[12]", "DAILY_LIMIT": "6", "MAIN_SHA": "m" * 40}
ON = {"APPS": '["","chatgpt-codex-connector"]'}
MISSING = object()


def comment(body=TASK, login="myavspace-cmyk", utype="User", app="chatgpt-codex-connector", issue=12, edited=False):
    c = {"id": 111, "body": body, "user": {"login": login, "type": utype}, "issue_url": f"https://api.github.com/repos/o/r/issues/{issue}",
         "created_at": "2026-12-12T10:00:00Z", "updated_at": "2026-12-12T10:05:00Z" if edited else "2026-12-12T10:00:00Z"}
    if app is not MISSING:
        c["performed_via_github_app"] = {"slug": app} if app else None
    return c


def reservation(source, issue=12, by="github-actions[bot]", utype="Bot", app="github-actions"):
    return {"user": {"login": by, "type": utype}, "performed_via_github_app": ({"slug": app} if app else None), "issue": issue,
            "body": f"Claude task accepted ... <!-- no-claude --> <!-- claude-reservation:v1 source={source} run=1 -->"}


def state(c, comments=(), fail=(), pulls=(), trees=None):
    json.dump({"comment": c, "comments": list(comments), "fail": list(fail), "pulls": list(pulls), "trees": trees or {}}, open(STATE, "w"))


PIN = "a" * 40
def pull(ref="claude/issue-12-run-5", draft=True, by="github-actions[bot]", repo="o/r", base="main", sha=PIN):
    return {"draft": draft, "user": {"login": by}, "head": {"ref": ref, "sha": sha, "repo": {"full_name": repo}}, "base": {"ref": base}}


def case(name, env, go, skip="", extra=None, reserve=None):
    r, o, log = run_step(wanted, {**BASE_ENV, **env})
    posts = [x for x in log if "POST" in x]
    ok = r.returncode == 0 and o.get("go") == go and o.get("skip", "") == skip and all(o.get(k) == v for k, v in (extra or {}).items())
    if reserve is not None:
        ok = ok and len(posts) == (1 if reserve else 0)
        if reserve:
            body = next(x.split("=", 1)[1] for x in posts[0] if x.startswith("body="))
            ok = ok and "<!-- claude-reservation:v1 source=comment:111 run=900 -->" in body and "<!-- no-claude -->" in body and not body.startswith("@claude")
    check(ok, f"authorize: {name} -> go={o.get('go')} skip={o.get('skip')!r} posts={len(posts)}" + ("" if ok else f" | {r.stderr[-300:]} {o}"))


# Authorization and provenance
state(comment()); case("ChatGPT task while the bridge is off (default apps)", {}, "false", "not_authorized", reserve=False)
state(comment()); case("ChatGPT task with the bridge enabled: reserved before Claude starts", ON, "true", "", {"source": "comment:111", "app": "chatgpt-codex-connector"}, reserve=True)
state(comment(app=None)); case("founder posting directly (provenance key present, null)", {}, "true", "", {"app": ""}, reserve=True)
state(comment(app=MISSING)); case("provenance key missing (unknown, not treated as the founder)", ON, "false", "not_authorized", reserve=False)
state(comment(app="claude")); case("interactive Claude session (claude app) is never a task source", ON, "false", "not_authorized", reserve=False)
state(comment(app="some-other-app")); case("another app acting for the owner", ON, "false", "not_authorized")
state(comment(login="someone-else")); case("non-coordinator", {**ON, "EVENT_LOGIN": "someone-else"}, "false", "not_authorized")
state(comment()); case("payload author differs from the live comment author", {**ON, "EVENT_LOGIN": "someone-else"}, "false", "not_authorized")
state(comment(utype="Bot")); case("bot account", ON, "false", "not_authorized")
state(comment()); case("issue not allowlisted", {**ON, "ISSUE": "99"}, "false", "not_authorized")
state(comment(issue=13)); case("comment belongs to a different issue than the event", ON, "false", "not_authorized")
state(comment(body="@claude Do the thing.")); case("task marker missing", {**ON, "EVENT_BODY": "@claude Do the thing."}, "false", "not_authorized")
state(comment(body=TASK + " <!-- no-claude -->")); case("no-claude marker present", {**ON, "EVENT_BODY": TASK + " <!-- no-claude -->"}, "false", "not_authorized")
state(comment(body="Please @claude do it <!-- claude-task:v1 -->")); case("does not start with @claude", {**ON, "EVENT_BODY": "Please @claude do it <!-- claude-task:v1 -->"}, "false", "not_authorized")
state(None); case("comment deleted before the run started", ON, "false", "gone", reserve=False)
state(comment(edited=True)); case("comment edited after posting", ON, "false", "edited", reserve=False)
state(comment(body=TASK + " extra")); case("live text differs from the event payload (replay of changed text)", ON, "false", "edited", reserve=False)

# Correction base: continue an open draft PR that the trusted publisher opened, pinned, with main's .github tree
FIX = "@claude Fix the review findings.\n<!-- claude-base:claude/issue-12-run-5 -->\n<!-- claude-task:v1 -->"
def base_case(name, go, skip="", extra=None, body=FIX, **st):
    state(comment(body=body), **st); case(name, {**ON, "EVENT_BODY": body}, go, skip, extra, reserve=(go == "true"))
base_case("correction on the publisher's open draft PR: pinned, stacked", "true", "", {"base_ref": "claude/issue-12-run-5", "base_pin": PIN}, pulls=[pull()])
base_case("correction stacked on an earlier correction", "true", "", {"base_ref": "claude/issue-12-run-5"}, pulls=[pull(base="claude/issue-12-run-4")])
base_case("no base marker: main", "true", "", {"base_ref": "main", "base_pin": ""}, body=TASK)
base_case("base PR not opened by the publisher", "false", "bad_base", pulls=[pull(by="myavspace-cmyk")])
base_case("base PR is not a draft", "false", "bad_base", pulls=[pull(draft=False)])
base_case("base PR from a fork", "false", "bad_base", pulls=[pull(repo="evil/r")])
base_case("no open PR for that branch", "false", "bad_base")
base_case("base branch's .github differs from main's", "false", "bad_base", pulls=[pull()], trees={PIN: "t-old"})
base_case("base marker for another issue", "false", "bad_base", body=FIX.replace("issue-12-", "issue-13-"), pulls=[pull(ref="claude/issue-13-run-5")])
base_case("non-Claude branch name", "false", "bad_base", body=FIX.replace("claude/issue-12-run-5", "main"))
base_case("injection in the branch name", "false", "bad_base", body=FIX.replace("run-5 -->", "run-5;touch x -->"))
base_case("two base markers", "false", "bad_base", body=FIX + "\n<!-- claude-base:claude/issue-12-run-6 -->", pulls=[pull()])
base_case("PR lookup fails: fail closed", "false", "check_failed", pulls=[pull()], fail=["/pulls?state=open"])
pub = J["publish"]["steps"]
pr_step = next(st for st in pub if st.get("id") == "pr")
check('-f base="$BASE_REF"' in pr_step["run"] and "^claude/issue-[0-9]+-run-[0-9]+$" in pr_step["run"] and pr_step["env"]["BASE_REF"] == "${{ needs.claude.outputs.base_ref || 'main' }}",
      "publish: the draft PR targets main or the validated correction base only")
co = next(st for st in J["claude"]["steps"] if str(st.get("uses", "")).startswith("actions/checkout"))
check(co["with"]["ref"] == "${{ steps.wanted.outputs.base_pin || github.sha }}", "claude job checks out main or the pinned base commit (never a moving ref)")

# Reservation: deduplication, serialization, cap, fail closed
state(comment())
case("first delivery reserves", ON, "true", reserve=True)
case("second delivery of the same comment (serialized after the first) is a duplicate", {**ON, "RUN_ID": "901"}, "false", "duplicate", reserve=False)
case("re-run after cancellation or report failure (same run, attempt 2) is a duplicate", {**ON, "RUN_ATTEMPT": "2"}, "false", "duplicate", reserve=False)
state(comment(), [reservation("comment:1111")]); case("dedup is exact (comment:1111 is a different task)", ON, "true", reserve=True)
state(comment(), [reservation("comment:111", by="myavspace-cmyk", utype="User", app="chatgpt-codex-connector")])
case("a human pasting a reservation marker does not block or count", ON, "true", reserve=True)
state(comment(), [reservation("comment:111", app=None)]); case("a bot reservation without the github-actions app is ignored", ON, "true", reserve=True)
state(comment(), [reservation(f"comment:{i}", issue=30 + i) for i in range(6)])
case("daily cap counts reservations repository-wide, even with no reports (6 reserved)", ON, "false", "daily_limit", reserve=False)
state(comment(), [reservation(f"comment:{i}") for i in range(5)]); case("under the daily cap (5 reserved)", ON, "true", reserve=True)
state(comment(), [reservation(f"c:{i}") for i in range(6)]); case("invalid limit value falls back to 6", {**ON, "DAILY_LIMIT": "lots"}, "false", "daily_limit")
state(comment(), fail=["repos/o/r/issues/12/comments"]); case("reservation lookup fails: fail closed", ON, "false", "check_failed", reserve=False)
state(comment(), fail=["repos/o/r/issues/comments?since="]); case("daily-cap lookup fails: fail closed", ON, "false", "check_failed", reserve=False)
state(comment(), fail=["POST:repos/o/r/issues/12/comments"]); case("reservation cannot be written: fail closed", ON, "false", "reservation_failed")

marker = os.path.join(tmp, "PWNED")
evil = f'@claude $(touch {marker}) `touch {marker}` "; touch {marker}; " <!-- claude-task:v1 -->'
state(comment(body=evil)); case("hostile comment body", {**ON, "EVENT_BODY": evil}, "true", reserve=True)
check(not os.path.exists(marker), "hostile comment body was not executed")

# ---------------------------------------------------------------- report step
rep = J["report"]["steps"][0]
REP_ENV = {"GH_TOKEN": "x", "REPO": "o/r", "NUMBER": "12", "RUN_URL": "https://github.com/o/r/actions/runs/900", "RULES": "success",
           "SANDBOX": "success", "CLAUDE": "success", "CHANGED": "true", "EXPORT_NOTE": "", "EXPORT_STATUS": "exported",
           "PATCH": "success", "REASON": "", "INSTALL": "success", "TYPECHECK": "success", "UNIT": "success", "BUILD": "success",
           "BRANCH": "claude/issue-12-run-900", "SHA": "a" * 40, "PR_URL": "https://github.com/o/r/pull/30", "PR_NOTE": "",
           "FILES": "README.md,src/app/page.tsx", "WANTED": "true", "SKIP": "", "SOURCE": "comment:111",
           "SOURCE_APP": "chatgpt-codex-connector", "TURNS": "9", "COST": "0.2763", "DURATION": "13012", "RUN_ID": "900", "RUN_ATTEMPT": "1",
           "HEAD_SHA": "b" * 40}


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
    state(None)
    r, _, log = run_step(rep, {**REP_ENV, **env})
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
            lambda d: d["source_app"] == "chatgpt-codex-connector" and d["issue"] == 12 and d["run_id"] == 900,
            lambda d: d["workflow"] == ".github/workflows/claude.yml" and d["head_sha"] == "b" * 40])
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

for sk in ("edited", "check_failed", "reservation_failed", "bad_base"):
    report(f"{sk} skipped", {"WANTED": "false", "SKIP": sk, "RULES": "", "SANDBOX": "", "CLAUDE": "", "EXPORT_STATUS": "", "PATCH": "not run",
                             "BRANCH": "", "SHA": "", "PR_URL": "", "FILES": "", "TURNS": "", "COST": "", "DURATION": ""}, f"skipped_{sk}", "false")

# Report job condition: posts for started tasks and for authorized-but-skipped tasks; never for unauthorized comments.
cond = J["report"]["if"]
check('["duplicate","daily_limit","edited","check_failed","reservation_failed","bad_base"]' in cond and "not_authorized" not in cond and "gone" not in cond,
      "report posts for started tasks and authorized skips; never replies to unauthorized or deleted comments")

# Usage step: numbers only.
use = next(s for s in J["claude"]["steps"] if s.get("id") == "usage")["run"]
check('=~ ^[0-9]+(\\.[0-9]+)?$' in use and "exit 0" in use, "usage step keeps numeric values only and never fails the job")

print(f"--- {F} failure(s)")
sys.exit(1 if F else 0)
