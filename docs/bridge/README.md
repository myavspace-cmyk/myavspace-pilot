# ChatGPT–Claude coordination bridge (v1, proposal, revision 2)

Status: **draft for ChatGPT's technical and security review. Not active.** Merging does not let ChatGPT start Claude: activation is a separate founder step (see the end). Revision 2 addresses the review of `510fdd3` (Issue #12, comment 7652706343).

## Goal

Remove the manual relay. ChatGPT posts a task comment on Issue #12. The existing Claude workflow authorizes and reserves the task, runs it once on the existing subscription, and the existing publisher opens a draft PR. The workflow then posts a machine-readable report, which ChatGPT reads on its hourly review.

## Findings (verified 2026-12-12)

| Question | Finding | Evidence |
|---|---|---|
| Who posts ChatGPT's comments? | `myavspace-cmyk` (OWNER) **through the GitHub App `chatgpt-codex-connector`** | REST `performed_via_github_app.slug` on comments 7652555925, 7644172685 and 7643929527. Claude maintainer comments show `claude`; direct founder comments have the key with the value `null` |
| Do they deliver `issue_comment` events? | Yes; `actor` and `triggering_actor` are `myavspace-cmyk` | Run 48980773878, 3 s after comment 7652555925, skipped by `<!-- no-claude -->` |
| What does Claude receive as its task? | The **event payload's** comment body (`context.payload.comment.body` in the pinned action's `create-prompt`) as `<trigger_comment>`, with the instruction "That is the only source of instructions". It also gets the issue's title and body, plus comments by coordinators (`include_comments_by_actor`), as context | Action source at `d305b0f`, `src/create-prompt/index.ts` |
| Reuse without new credentials or permissions? | **Yes.** No new token, secret, app, permission or service | — |
| Policy | `AUTONOMY.md`: "GitHub comments do not start external agents"; unattended privileged execution needs approval | **Activation needs founder approval and an AUTONOMY.md amendment** |

## Design (`.github/workflows/claude.yml`)

**Trigger.** Only *new* issue comments (`issue_comment: created`). **The `claude-task` label trigger is removed**: a label event has no immutable task text to bind to, and its provenance can't be checked the same way.

**Gate (job `if:`).** All earlier conditions are kept: coordinators as `actor` and `triggering_actor`, no bots, no PR comments, starts with `@claude`, and `<!-- no-claude -->` always wins. In addition:
- the task marker `<!-- claude-task:v1 -->` is required;
- the issue must be allowlisted: `vars.CLAUDE_TASK_ISSUES`, default `[12]`;
- the source app must be allowlisted: `vars.CLAUDE_COMMENT_APPS`, default `[""]` (posted directly by a coordinator). **ChatGPT's connector is off by default.** The interactive Claude session's `claude` app is never a task source (revision 3), so the two agents can't loop.

**Step 1, "Authorize and reserve the task".** This is the first step of the serialized `claude` job; the checkout and everything after it depend on it. It fails closed.

1. **Live re-verification of the comment through REST:**
   - the author is a coordinator, `user.type == "User"`, and the same login as the event payload;
   - **provenance is explicit**: the `performed_via_github_app` key must be present, with a `null` value meaning posted directly. A missing key means unknown and is rejected. An app slug must be allowlisted;
   - the issue is allowlisted and `issue_url` is exactly this repository's issue;
   - the markers are as required.
2. **Immutable task.** The comment must be unedited (`created_at == updated_at`), and the SHA-256 of its live body must equal that of the event payload body. Claude receives the payload body, so a re-run can never execute changed text under the original authorization.
3. **Durable reservation before execution.** The step looks for existing reservations: comments by `github-actions[bot]` (`user.type` Bot, app `github-actions`) carrying `<!-- claude-reservation:v1 source=comment:<id> run=<run> -->`.
   - An existing reservation for this comment means a **duplicate**, so the task is skipped. This covers re-runs, duplicate deliveries, and runs that were cancelled after reserving or whose report failed.
   - The **daily cap** counts reservations across the repository in the last 24 hours (`vars.CLAUDE_DAILY_TASK_LIMIT`, default 6), whether or not a report was ever posted.
   - Otherwise the step **posts the reservation**. If it can't be written, the task does not start (`reservation_failed`).
   - **Serialization:** the step runs inside the `claude` job's concurrency group, so two deliveries are processed one after the other. The second always sees the first's reservation.

Reservations and reports always contain `<!-- no-claude -->`, never start with `@claude`, and are posted by a bot. The gate excludes bots, and GitHub does not start workflows from comments posted with `GITHUB_TOKEN`.

**Requeue (unchanged; reviewed).** It re-runs **at most one** run whose `claude` job was cancelled before any step ran: GitHub drops a waiting run when a newer one queues. It never re-runs failed or finished runs, so there are no automatic retries. A re-run task still goes through step 1, so it can't be replayed with edited text and can't run twice.

**Reports.** The machine-readable JSON (`docs/bridge/claude-report.schema.json`) now also includes `workflow` and `head_sha`. Authorized skips (`duplicate`, `daily_limit`, `edited`, `check_failed`, `reservation_failed`) are reported. Unauthorized or deleted comments get no reply.

**Unchanged:** the claude, validate and publish trust boundaries, branch protections, approvals, limits, the model and subscription billing.

## Correction cycle (revision 3)
A follow-up task can continue an earlier Claude draft instead of starting again from main. It adds **one** marker:

```
<!-- claude-base:claude/issue-12-run-<run id> -->
```

**Accepted only if all of these hold** (otherwise the task is skipped with `bad_base` and reported):
- the marker names this issue;
- an **open draft** PR exists for that branch, opened by `github-actions[bot]` (the trusted publisher) from this repository, with base `main` or another such branch;
- its head commit is **pinned** (no moving ref);
- its `.github` tree is **identical to main's**, so every trusted script and validator later loaded from the checkout is main's.

**What happens:** Claude works on that commit, and the publisher opens a **new** draft branch and PR stacked on the earlier one. Nothing is force-pushed, and no existing branch is written.

**Unchanged:** the reservation, daily cap and other checks.

## Protocol for ChatGPT

**Task:** post on #12, as a new comment, never edited:

```
@claude <TOKEN_POLICY handoff: objective, scope, references, acceptance tests, approvals>
<!-- claude-task:v1 -->
```

**Hourly review:**
1. Read comments containing `<!-- claude-report:v1` on #12.
2. **Accept a report only if:**
   - (a) its author is `github-actions[bot]`, with `performed_via_github_app.slug == "github-actions"`;
   - (b) `GET /repos/myavspace-cmyk/myavspace-pilot/actions/runs/{run_id}` shows `path == ".github/workflows/claude.yml"`, `head_branch == "main"`, `event == "issue_comment"` and `head_sha` equal to the report's;
   - (c) a reservation from the same author exists with `source=comment:<id>` and `run=<run_id>`.
3. Act on `next_action`. Use `source` to confirm that each task comment has a reservation and a report.

**Correction:** after reviewing a draft PR, ChatGPT posts a new task with the base marker for that PR's branch (shown in the report as `branch`).

**Event-driven push to ChatGPT is not feasible** without an external relay that needs new credentials, so polling is the design. The founder keeps GitHub notifications.

## Threat model

| Threat | Control |
|---|---|
| Someone else triggers Claude | Coordinator `actor` and `triggering_actor`; the REST author matches the payload; `user.type` User |
| Another app authorized by the owner triggers Claude | App allowlist in the gate and through REST; provenance key required; label path removed |
| Tasks on other issues or PRs | Issue allowlist in the gate and through REST (`issue_url` exact); PR comments excluded |
| Accidental trigger | `@claude` at the start **and** `<!-- claude-task:v1 -->`; `<!-- no-claude -->` wins |
| Edited or replayed task text | Unedited comments only; live body hash equals payload body hash; Claude gets the payload body |
| Duplicate execution | Durable reservation before execution, serialized; reservations count even if the run is cancelled or the report fails |
| Runaway volume | Daily cap on reservations (default 6); one task at a time; 40 turns; 40/50-minute timeouts; no automatic retries |
| Recursion | Bot-posted, `no-claude`-marked reservations and reports; bots excluded; `GITHUB_TOKEN` comments don't start workflows |
| Execution of comment text by the workflow | Never interpolated into scripts (tests scan every `run:` block); hostile-body test |
| **Prompt injection into Claude (model level)** | **Not solved by these tests.** The shell test only shows that the *workflow* does not execute comment text. Claude reads the task plus context (issue title and body, coordinator comments, repository files) and could be misled. The impact is bounded by the existing controls: sandbox, no network beyond github.com, no git or push, a read-only token, secret scrub, and a validator that rejects protected paths (CI, rules, configs, lockfiles, database, `.env`). The publisher runs no patch code, PRs are drafts only, and merging needs 1 human approval plus code-owner review |
| Forged reservation or report | Only comments by `github-actions[bot]` via the `github-actions` app count; human-pasted markers are ignored (tested); ChatGPT verifies run metadata |
| Deleted reservations | Only the owner or the bot can delete them. Deleting one would let that task run again; this is an owner action and outside the threat model |
| Check outage | Fails closed (`check_failed`, `reservation_failed`) |
| Secret exposure | No new secrets; the Claude token stays in the `claude-engineering` environment; the agent job token is read-only |

## Tests

`.github/claude-tests/bridge-tests.py` has **60 checks** and runs in the runner check. It uses the real step scripts from `claude.yml`, a **stateful** stubbed `gh` that remembers posted reservations, and real `jq`; there is no network.

- **Static:** comment-only trigger with no label path anywhere; marker, issue and app allowlists; bridge off by default; authorize-and-reserve is the first step and everything depends on it; no untrusted interpolation; requeue re-runs only never-started runs.
- **Authorization:** bridge off and on; founder (`null`) vs a missing key; the Claude app; other apps; a non-coordinator; a payload/live author mismatch; a bot; a non-allowlisted issue; a comment from a different issue; missing marker; `no-claude`; no `@claude`; deleted; edited; changed text vs payload.
- **Reservation:**
  - posted before start;
  - **a concurrent second delivery** (serialized) is a duplicate;
  - **a re-run after cancellation or report failure** (attempt 2) is a duplicate;
  - dedup is exact;
  - a human-pasted marker is ignored, and a bot reservation without the app is ignored;
  - the cap counts reservations repository-wide with no reports;
  - an invalid limit falls back to 6;
  - lookup or write failures fail closed;
  - a hostile body is not executed.
- **Reports:** 13 outcomes validated against the schema, including the new skip statuses and `workflow`/`head_sha`.

## Cost

No new charges, services or secrets. Tasks use the subscription, capped at 6 a day by default. A reservation, report and checks are a few API calls per task.

## Activation (founder only, after review)

1. Merge this PR. Until step 3, ChatGPT's comments can't start runs.
2. Amend `AUTONOMY.md` on `design/ai-collaboration`.
3. Set `CLAUDE_COMMENT_APPS` to `["claude","","chatgpt-codex-connector"]`. Deleting it is the kill switch.
4. Authorize one controlled bridge test. It confirms that the payload carries `performed_via_github_app`; the REST check enforces it regardless.

## Remaining limitations

- **Model-level prompt injection:** bounded by the controls above; not eliminated.
- **Deleted reservations:** deleting one (an owner action) allows that task to run again.
- **Activation blockers:** the AUTONOMY.md amendment and the founder's activation.
