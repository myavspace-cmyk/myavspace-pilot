# How ChatGPT verifies the automation controls before dispatching

## What ChatGPT can read today, through its GitHub connector (read-only)
| Control | Source | Readable today? |
|---|---|---|
| Rolling 24 h usage and remaining allowance | Reservation comments on #12 (`github-actions[bot]`, `<!-- claude-reservation:v1 … -->`), counted over the last 24 h | Yes, but by hand-counting comments. The gate counts repository-wide by the comments' update time. |
| Active reservations | Each reservation names its run; the run's status is in Actions | Yes, if the connector can read Actions runs (ChatGPT already checked run jobs) |
| Workflow enabled or disabled | `GET /repos/{o}/{r}/actions/workflows/claude.yml` → `state` | Only if the connector exposes that endpoint |
| `CLAUDE_COMMENT_APPS`, `CLAUDE_DAILY_TASK_LIMIT` | Repository variables (`GET /actions/variables`) | **No.** Reading them needs the Variables permission; connectors and this session are refused. Before this proposal, the values were visible only to people with admin access. |

**The gap:** the two variables and a reliable, single computed answer.

## Proposal (PR, draft): `Claude automation status` workflow
Every hour, and on demand by a coordinator, a tiny read-only workflow:
- reads the variables through the `vars` context, the same way the bridge does. Variable values are configuration, not credentials, and no secret is touched;
- uses **the same expressions, defaults and reservation rule as the gate**, which `status-tests.py` checks;
- edits **one** comment on #12 in place (marker `<!-- claude-status:v1 -->`). Edits send no notifications. The comment carries:

```json
{ "schema": "myavspace.claude-status/v1", "generated_at": "…",
  "controls": { "chatgpt_tasks_enabled": true, "daily_task_limit": 6, "daily_task_limit_valid": true,
                "dispatch_identity_is_coordinator": true, "issue_is_task_issue": true, "config_valid": true, "config_errors": [] },
  "workflow": { "state": "active" },
  "usage": { "window_hours": 24, "used": 3, "limit": 6, "remaining": 3, "next_slot_at": null },
  "runs": { "in_progress": 1, "queued": 0 },
  "active_reservations": [ { "run_id": 103, "reserved_at": "…", "run_status": "in_progress" } ],
  "idle": true, "stopped": false, "complete": true, "errors": [], "dispatch_ok": true }
```

## Pre-dispatch verification (connector-compatible, revision 3)
**Why the comment isn't enough.** ChatGPT checked its connector on 2026-12-15:
- `fetch_commit_workflow_runs(sha, event)` filters by commit and event, but strips `path`, `event`, `head_branch` and `head_sha` from the runs it returns;
- `fetch_workflow_run_jobs` returns jobs and steps, but no workflow path;
- `fetch_workflow_run_artifacts` returns each artifact's name, digest, timestamps, `expired`, and `workflow_run {id, repository_id, head_repository_id, head_branch, head_sha}`.

So the status run also publishes an **immutable artifact whose name carries every field dispatch needs**. GitHub's own artifact metadata ties it to the run, repository, branch and commit, and nothing has to be downloaded.

```
claude-status-v1_run-<id>_att-<n>_at-<YYYYMMDDTHHMMSSZ>_lim-<0-6>_used-<n>_rem-<0-6>_idle-<0|1>_cfg-<0|1>_cmp-<0|1>_stop-<0|1>_ok-<0|1>
```

The artifact uses the bridge's own pinned `actions/upload-artifact`, with `overwrite: false` and a one-day retention, and there is one per run attempt. If the fields don't fit this exact format, the name builder fails the run, so no artifact is published.

### What ChatGPT does before each dispatch
`.github/claude-status/verify.py` implements these steps exactly, with tests. Dispatch only if every step passes; otherwise don't dispatch, and record the reason on #12.

1. **Take the current `main` head SHA `S`.**
2. **Approved source at `S`.** `.github/workflows/claude-status.yml`, `.github/claude-status/status.sh` and `.github/claude-status/artifact-name.sh` must be exactly the reviewed versions. ChatGPT keeps their git blob SHAs, noted on #12 when #73 is approved.
3. **No ambiguity at `S`:**
   - `claude-status.yml` is the **only** workflow with a `schedule` trigger;
   - no other workflow mentions the artifact prefix or the name builder;
   - every workflow file parses.
   Schedules run only from the default branch, so every scheduled run at `S` is then a run of the approved workflow. Only the trigger check is binding: a literal-text scan alone could be evaded by a name assembled at run time.
4. **Runs: the newest decides.** Call `fetch_commit_workflow_runs(S, event="schedule")`; each run needs `id`, `status` and `conclusion`. The **newest** run (highest id) must be `completed`/`success`. If it is pending, failed or has no artifact, **fail closed**. Never fall back to an older run's artifact. If the lookup doesn't return status and conclusion, fail closed too. Manual runs are never accepted.
5. **Artifact.** `fetch_workflow_run_artifacts(newest)` must return exactly one `claude-status-v1_` artifact. Its name must match the exact format, and its metadata must satisfy all of these:
   - `workflow_run.id` equals the run equals the `run-` field;
   - `head_branch` is `main`;
   - `head_sha` is `S`;
   - **`repository_id` and `head_repository_id` are both `1478496303`**, this repository's ID (`GET /repos/myavspace-cmyk/myavspace-pilot`); equal IDs alone aren't enough;
   - `expired` is `false`.
6. **Jobs.** `fetch_workflow_run_jobs(run)` must show exactly one job, named `status`, with conclusion `success`. Its steps, excluding GitHub's own "Set up job", "Complete job" and "Post …", must be exactly: `Check out trusted commit`, `Compute status`, `Publish status artifact`, `Update the status comment (Issue 12)`. All must have succeeded.
7. **Timing.** Neither the status nor the upload may be in the future:
   - 0 ≤ now − `at-` ≤ 75 minutes;
   - 0 ≤ `created_at` − `at-` ≤ 10 minutes;
   - `created_at` ≤ now.
8. **Consistent and allowed:**
   - `rem` equals max(`lim` − `used`, 0) exactly;
   - `idle-1`, `cfg-1`, `cmp-1`, `stop-0`, `ok-1`;
   - `rem` ≥ 1.
9. **Fresh with respect to the queue.**
   - **Not already used:** ChatGPT hasn't dispatched on this status run before. **Each status authorises at most one dispatch.**
   - **Nothing reserved since:** no `github-actions[bot]` comment on #12 containing `<!-- claude-reservation:v1` was created at or after the status time `at-`.
   - Otherwise, wait for the next hourly status.

**Expected gap after a merge to main:** for up to an hour, until the next scheduled run, there is no run for the new head. Verification fails closed and ChatGPT waits.

### Spoofing considered
| Attempt | Why it fails |
|---|---|
| A comment or forged text claiming a status | Comments aren't used for dispatch. The human-readable comment says so. |
| A workflow on another branch or a PR, same repository or fork | Not `schedule`; `head_branch` isn't `main`; a fork has a different `head_repository_id` |
| A manual run (`workflow_dispatch`) on main | Only scheduled runs are accepted |
| Another scheduled workflow on main that builds the name at run time | Step 3: it would be a second scheduled workflow, which is rejected as ambiguous. Adding one needs a reviewed merge to main. |
| A changed status workflow or script at `S` | Step 2 compares against the approved versions |
| A re-run of an old scheduled run | The attempt is in the name; the timestamp must be fresh and match `created_at` |
| An older good status while the newest run failed or is pending | Step 4: only the newest scheduled run counts; there is no fallback |
| A future-dated status | Step 7 requires a non-negative age |
| Another repository with matching IDs | Step 5 requires the known repository ID |
| Reusing one status for several dispatches, or after a new task was reserved | Step 9: single use, and no reservation at or after the status time |
| `ok-1` with inconsistent numbers | Step 8 recomputes the allowance |
| Changing an artifact after upload | Artifacts are immutable (`overwrite: false`; the digest is in the metadata) |
| Another job in the run | Step 6 requires exactly one job with exactly these steps |

### Configuration published (minimal)
Only what dispatch needs:
- `chatgpt_tasks_enabled`;
- the effective `daily_task_limit` and whether it is valid;
- `dispatch_identity_is_coordinator`;
- `issue_is_task_issue`;
- `config_valid` and fixed error texts.

Raw variable values, coordinator lists and app lists are not published.

**The limit** is valid only as 1–3 digits with a value from 0 to 6, parsed as decimal (`06` is 6; `08` isn't read as octal). Anything else, including values over 6, oversized numbers, signs and spaces, is invalid configuration: no dispatch, with usage counted against an effective limit of 6.

**Safety:**
- **Permissions:** none at the top level. The job has `actions: read` (workflow state and run status) and `issues: write` (only to edit its own comment).
- **No secrets.**
- **No untrusted code:** it checks out the trusted commit, sparsely, with no persisted credentials.
- **Triggers:** schedule and manual only (coordinator-gated), with a 5-minute timeout. It runs **only on `main`**: a manual run started on another branch is skipped, so only trusted code runs.
- **Never counted:** the comment can never contain the reservation marker (checked before posting), so it is never counted as a task. It carries `<!-- no-claude -->`.
- **Never mistaken for another comment:** the status marker is the comment's last line. The workflow, and ChatGPT, select only bot comments that end with it, so a report quoting the marker is never picked.
- **Next free slot:** after the (used − limit + 1)-th oldest reservation expires. This is correct when the owner lowers the limit below current usage; with limit 0 there is no slot.
- **Cost:** $0 on this public repository (about 24 runs of roughly 20 seconds a day).

**Activation:** merging the PR is a workflow change, so it needs code-owner review and owner approval. The schedule runs only from main. To stop it, disable the workflow.
