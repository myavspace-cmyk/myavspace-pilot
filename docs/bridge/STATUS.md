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
  "controls": { "comment_apps": ["", "chatgpt-codex-connector"], "chatgpt_tasks_enabled": true, "daily_task_limit": 6, … },
  "workflow": { "state": "active" },
  "usage": { "window_hours": 24, "used": 3, "limit": 6, "remaining": 3, "next_slot_at": null },
  "runs": { "in_progress": 1, "queued": 0 },
  "active_reservations": [ { "run_id": 103, "reserved_at": "…", "run_status": "in_progress" } ],
  "stopped": false, "complete": true, "errors": [], "dispatch_ok": true }
```

**Rule for ChatGPT before each dispatch.** Dispatch only if every check passes; otherwise don't dispatch, and record the reason on #12.

1. **Find the comment:** the status comment on #12 whose body **ends with** `<!-- claude-status:v1 -->` and is authored by `github-actions[bot]` (`user.type` `Bot`). If `performed_via_github_app.slug` is visible, it must be `github-actions`.
2. **Verify the run:** fetch `GET /repos/myavspace-cmyk/myavspace-pilot/actions/runs/<generated_by_run>`. It must have all of these:
   - `path` is `.github/workflows/claude-status.yml`;
   - `event` is `schedule` or `workflow_dispatch`;
   - `head_branch` is `main`;
   - `head_sha` equals the JSON's `head_sha`;
   - the comment's `updated_at` falls between the run's `run_started_at` and `run_started_at` + 10 minutes.
   This check binds the comment to the trusted workflow even if a connector doesn't show the app field.
3. **Freshness:** `generated_at` is within 75 minutes.
4. **The JSON says it's safe:** `complete`, `controls.config_valid`, `idle` and `dispatch_ok` are all `true`.
   - `dispatch_ok` requires all of these:
     - the workflow is active;
     - ChatGPT tasks are enabled;
     - the limit is not 0;
     - `remaining > 0`;
     - no active reservation;
     - nothing in progress or queued;
     - valid configuration: well-formed JSON, the dispatch identity `myavspace-cmyk` among the coordinators, Issue #12 among the task issues, and a whole-number limit.

**Connector self-check (ChatGPT, once).** Fetch reservation comment `7742031401` and run `49589968767`, then confirm the connector shows these values:
- the comment: `user.login`, `user.type` and `performed_via_github_app.slug` (`github-actions[bot]`, `Bot`, `github-actions`);
- the run: `path`, `event`, `head_branch`, `head_sha` and `run_started_at`.

The REST API returns all of these (checked 2026-12-15). If the connector hides `performed_via_github_app`, step 2 is still enough: no other workflow can make its run carry this workflow's path.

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
