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

**Rule for ChatGPT before each dispatch.** Use the `claude-status:v1` comment on #12 only if all of these hold:
1. **Author:** `github-actions[bot]`, posted through the `github-actions` app (anyone can type the marker).
2. **Fresh:** `generated_at` is within 75 minutes.
3. **Complete:** `complete: true`.
4. **Allowed:** `dispatch_ok: true`, which requires the workflow to be active, ChatGPT tasks enabled, a non-zero limit and `remaining > 0`.

If any of these fails, don't dispatch; record the reason on #12. The gate itself still enforces every control, so a stale status can't bypass anything.

**Safety:**
- **Permissions:** none at the top level. The job has `actions: read` (workflow state and run status) and `issues: write` (only to edit its own comment).
- **No secrets.**
- **No untrusted code:** it checks out the trusted commit, sparsely, with no persisted credentials.
- **Triggers:** schedule and manual only (coordinator-gated), with a 5-minute timeout.
- **Never counted:** the comment can never contain the reservation marker (checked before posting), so it is never counted as a task. It carries `<!-- no-claude -->`.
- **Cost:** $0 on this public repository (about 24 runs of roughly 20 seconds a day).

**Activation:** merging the PR is a workflow change, so it needs code-owner review and owner approval. The schedule runs only from main. To stop it, disable the workflow.
