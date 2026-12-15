#!/usr/bin/env python3
"""Reference implementation of ChatGPT's pre-dispatch check, using ONLY what its GitHub connector returns
(checked on run 49589968767, 2026-12-15):
  fetch_commit_workflow_runs(sha, event)  -> run ids for that commit and event (path/event/branch/sha are stripped,
                                             but the query itself filters by SHA and event)
  fetch_workflow_run_artifacts(run_id)    -> artifact name, digest, created_at, expired, and
                                             workflow_run {id, repository_id, head_repository_id, head_branch, head_sha}
  fetch_workflow_run_jobs(run_id)         -> jobs with name, status, conclusion and steps (name, conclusion)
  file contents at a commit               -> the workflow files at that SHA
verify(...) returns (ok, reason). Anything missing, ambiguous or unexpected fails closed."""
import datetime as dt
import re

import yaml

NAME = re.compile(r"^claude-status-v1_run-(?P<run>[0-9]+)_att-(?P<att>[0-9]+)_at-(?P<at>[0-9]{8}T[0-9]{6}Z)_lim-(?P<lim>[0-6])"
                  r"_used-(?P<used>[0-9]+)_rem-(?P<rem>[0-6])_idle-(?P<idle>[01])_cfg-(?P<cfg>[01])_cmp-(?P<cmp>[01])"
                  r"_stop-(?P<stop>[01])_ok-(?P<ok>[01])$")
PREFIX = "claude-status-v1_"
WORKFLOW = ".github/workflows/claude-status.yml"
JOB = "status"
STEPS = ["Check out trusted commit", "Compute status", "Publish status artifact", "Update the status comment (Issue 12)"]
RUNNER_STEPS = ("Set up job", "Complete job")   # added by GitHub; "Post <step>" entries are the steps' own cleanup
MAX_AGE = dt.timedelta(minutes=75)
REPOSITORY_ID = 1478496303                     # myavspace-cmyk/myavspace-pilot (GET /repos/myavspace-cmyk/myavspace-pilot -> id)
MAX_UPLOAD_LAG = dt.timedelta(minutes=10)


def ts(s):
    return dt.datetime.strptime(s.replace("-", "").replace(":", ""), "%Y%m%dT%H%M%SZ").replace(tzinfo=dt.timezone.utc)


APPROVED_PATHS = (WORKFLOW, ".github/claude-status/status.sh", ".github/claude-status/artifact-name.sh")


def verify(main_sha, runs_for_sha_schedule, artifacts_by_run, jobs_by_run, files_at_sha, approved, now,
           reservations_at=(), used_status_runs=()):
    """main_sha: current main head. runs_for_sha_schedule: runs from fetch_commit_workflow_runs(main_sha, "schedule"),
    each {id, status, conclusion} (or bare ids, treated as unknown status).
    reservations_at: created_at of every github-actions[bot] "<!-- claude-reservation:v1" comment on #12 (ISO 8601).
    used_status_runs: status run ids ChatGPT has already dispatched on (each status authorises one dispatch at most).
    files_at_sha: {path: text} for every file in .github/workflows at main_sha plus the APPROVED_PATHS scripts.
    approved: {path: text} of the reviewed versions of APPROVED_PATHS (ChatGPT keeps their git blob SHAs)."""
    # 1. Source: the approved workflow and scripts are at this SHA, and nothing else can produce the artifact.
    for p in APPROVED_PATHS:
        if p not in approved or files_at_sha.get(p) != approved[p]:
            return False, f"{p} at this commit is not the approved version"
    workflow_files_at_sha = {p: t for p, t in files_at_sha.items() if p.startswith(".github/workflows/")}
    # Only scheduled runs are accepted, and schedules run only from the default branch, so if claude-status.yml is the
    # ONLY workflow at this commit with a schedule trigger, every scheduled run of this commit is a run of it. A
    # literal-text scan alone could be evaded (a name assembled at run time), so the trigger check is the binding one.
    def triggers(text):
        try:
            doc = yaml.safe_load(text) or {}
        except yaml.YAMLError:
            return None
        on = doc.get("on", doc.get(True)) if isinstance(doc, dict) else None
        return {on} if isinstance(on, str) else set(on or [])
    scheduled = []
    for p, t in workflow_files_at_sha.items():
        tr = triggers(t)
        if tr is None:
            return False, f"ambiguous: cannot parse {p}"
        if "schedule" in tr:
            scheduled.append(p)
    if scheduled != [WORKFLOW]:
        return False, f"ambiguous: scheduled workflows at this commit are {scheduled}, expected only {WORKFLOW}"
    others = [p for p, t in workflow_files_at_sha.items() if p != WORKFLOW and (PREFIX in t or "claude-status/artifact-name.sh" in t)]
    if others:
        return False, f"ambiguous: other workflows can produce status artifacts: {others}"
    # 2. The NEWEST scheduled run of this exact commit decides; it is never skipped in favour of an older one. If it
    #    is pending, failed, or published no status artifact, verification fails closed (wait for the next run).
    runs = [r if isinstance(r, dict) else {"id": r} for r in runs_for_sha_schedule]
    if not runs:
        return False, "no scheduled run of the current main commit yet"
    newest = max(runs, key=lambda r: r["id"])
    rid = newest["id"]
    if newest.get("status") != "completed" or newest.get("conclusion") != "success":
        return False, f"newest scheduled run {rid} is {newest.get('status')}/{newest.get('conclusion')}: wait for a successful run"
    arts = [x for x in artifacts_by_run.get(rid, []) if x["name"].startswith(PREFIX)]
    if len(arts) != 1:
        return False, f"newest scheduled run {rid} has {len(arts)} status artifacts (needs exactly 1)"
    a = arts[0]
    m = NAME.match(a["name"])
    if not m:
        return False, "artifact name is not in the exact status format"
    wr = a.get("workflow_run") or {}
    if not (wr.get("id") == rid == int(m["run"]) and wr.get("head_branch") == "main" and wr.get("head_sha") == main_sha
            and wr.get("repository_id") == REPOSITORY_ID and wr.get("head_repository_id") == REPOSITORY_ID):
        return False, "artifact metadata does not match this repository, main, this commit and this run"
    if a.get("expired") is not False:
        return False, "artifact expired"
    # 3. The run did exactly what the approved workflow does, and succeeded.
    jobs = jobs_by_run.get(rid) or []
    if len(jobs) != 1 or jobs[0]["name"] != JOB or jobs[0].get("conclusion") != "success":
        return False, "run does not have exactly one successful 'status' job"
    steps = [s["name"] for s in jobs[0].get("steps", []) if s["name"] not in RUNNER_STEPS and not s["name"].startswith("Post ")]
    if steps != STEPS or any(s.get("conclusion") != "success" for s in jobs[0].get("steps", [])):
        return False, "run steps differ from the approved workflow or did not all succeed"
    # 4. Fresh, and the artifact was uploaded right after the status was computed.
    at, created = ts(m["at"]), dt.datetime.fromisoformat(a["created_at"].replace("Z", "+00:00"))
    if not (dt.timedelta(0) <= now - at <= MAX_AGE and dt.timedelta(0) <= created - at <= MAX_UPLOAD_LAG and created <= now):
        return False, "stale, future-dated or inconsistent timestamps"
    # 5. The status must be internally consistent and allow dispatch.
    lim, used, rem = int(m["lim"]), int(m["used"]), int(m["rem"])
    if rem != max(lim - used, 0):
        return False, f"allowance arithmetic is inconsistent: lim {lim} - used {used} != rem {rem}"
    f = {k: m[k] for k in ("idle", "cfg", "cmp", "stop", "ok")}
    if f != {"idle": "1", "cfg": "1", "cmp": "1", "stop": "0", "ok": "1"} or rem < 1:
        return False, f"status does not allow dispatch: {m.groupdict()}"
    # 6. Single use, and nothing reserved since: a status taken before a reservation no longer describes the queue.
    if rid in set(used_status_runs):
        return False, f"status run {rid} was already used for a dispatch: wait for the next status"
    later = [r for r in reservations_at if dt.datetime.fromisoformat(r.replace("Z", "+00:00")) >= at]
    if later:
        return False, f"{len(later)} task reservation(s) since this status was taken: wait for the next status"
    return True, f"dispatch allowed by run {rid} ({a['name']})"
