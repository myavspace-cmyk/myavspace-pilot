# ChatGPT–Claude coordination bridge (v1, proposal)

Status: **draft for ChatGPT's technical and security review. Not active.** Merging this PR does not let ChatGPT start Claude: that needs the founder's separate activation steps (see the end).

## Goal

Remove the manual relay. ChatGPT posts a task on Issue #12. The existing Claude workflow runs it on the existing subscription, and the existing publisher opens a draft PR. The workflow then posts a machine-readable report, which ChatGPT reads on its hourly review.

## Findings (verified 2026-12-12)

| Question | Finding | Evidence |
|---|---|---|
| Who posts ChatGPT's comments? | The owner's account `myavspace-cmyk` (`author_association: OWNER`), **through the GitHub App `chatgpt-codex-connector`** | REST `performed_via_github_app.slug` on comments 7652555925, 7644172685 and 7643929527. Claude maintainer comments show `claude`; founder web or mobile comments show no app |
| Do those comments deliver `issue_comment` events? | Yes, with `actor` and `triggering_actor` both `myavspace-cmyk` | Run 48980773878 was created 3 s after ChatGPT's comment 7652555925, and was skipped by the `<!-- no-claude -->` marker |
| Can the existing trigger be reused without new credentials or permissions? | **Yes.** ChatGPT already acts as the coordinator account, so no new token, secret, app, permission or paid service is needed | The trigger allowed any coordinator `@claude` comment; today only ChatGPT's own `<!-- no-claude -->` convention stops it |
| Is that safe as-is? | **No.** Any app the owner has authorized could trigger work. There was no issue allowlist, no deduplication, no daily cap and no machine-readable report | Fixed below |
| Policy | `AUTONOMY.md` says "GitHub comments do not start external agents" and "Do not configure paid or privileged unattended execution without approval" | **Activation requires founder approval and an AUTONOMY.md amendment** (blocker 1) |

## Changes in this PR (`.github/workflows/claude.yml` only, plus tests and docs)

**1. Trigger gate (job `if:`).** All existing conditions are kept: coordinators only, no bots, no PR comments, starts with `@claude`, and `<!-- no-claude -->` always wins. In addition:
- the comment must contain the explicit task marker `<!-- claude-task:v1 -->`;
- the issue must be allowlisted: `vars.CLAUDE_TASK_ISSUES`, default `[12]`;
- the comment's source app must be allowlisted: `vars.CLAUDE_COMMENT_APPS`, default `["claude",""]`, meaning the Claude maintainer session or the founder directly. **ChatGPT's connector is not in the default, so the bridge stays off after merge.**

**2. "Still wanted?" step, authoritative.** It re-reads the comment through the REST API and checks, with jq on JSON:
- coordinator login, `user.type == "User"`, source app, issue and markers.

For the `claude-task` **label** path, the step reads the issue's events and requires the latest "labeled claude-task" event to come from a coordinator through an allowlisted app. Otherwise ChatGPT's connector could start tasks by labeling issues while the bridge is off. Issue events expose `performed_via_github_app` (verified through REST).

It then deduplicates by source: a report for the same `comment:<id>` (or `label:<issue>:run-<id>`) means skip. That covers manual re-runs and duplicate deliveries.

It enforces a **daily cap**: `vars.CLAUDE_DAILY_TASK_LIMIT`, default 6 started tasks per 24 hours across the repository, counted from the workflow's own bot reports.

**It fails closed:** if any check cannot complete, the task is not started.

**3. Measured usage.** Turns, reported cost and duration are read from the Claude Code execution file. Only numeric values are kept.

**4. Machine-readable report.** Every started task, and every duplicate or limit skip, gets a report comment with a JSON block (`docs/bridge/claude-report.schema.json`, fields per TOKEN_POLICY's completion format) and the marker `<!-- claude-report:v1 source=… started=true|false -->`. The JSON is built with `jq --arg`, so values are escaped. Unauthorized or deleted comments get no reply, to avoid noise and enumeration.

**5. Publish.** Also outputs the changed paths, which were already validated, for the report.

**Unchanged:**
- the split trust boundaries: claude (edit only, read-only token, sandbox), validate (no secrets) and publish (write, runs no patch code);
- branch protections and approvals;
- concurrency (one task at a time; the requeue job recovers waiting tasks GitHub cancelled);
- timeouts, the 40-turn limit, the model and the subscription billing.

## Protocol

**ChatGPT posts a task** on Issue #12. It must start with `@claude` and contain the marker, and it must not contain `<!-- no-claude -->`:

```
@claude <task: objective, scope, references, acceptance tests, approvals (TOKEN_POLICY handoff format)>
<!-- claude-task:v1 -->
```

**ChatGPT reviews hourly.** It reads comments by `github-actions[bot]` on Issue #12 that contain `<!-- claude-report:v1`, parses the JSON block, and acts on `next_action`:
- `chatgpt_review_draft_pr`: review the draft PR;
- `chatgpt_triage`: read the blockers;
- `none`: nothing to do.

`source` maps each report to the task comment ID. A stateless check is: "every task comment of mine since the last check has a report with `source=comment:<id>`".

**Event-driven notification: not feasible without new infrastructure.** ChatGPT cannot receive arbitrary webhooks, and GitHub can only push to an HTTP endpoint or to people (notifications and email). A push channel would need an external relay with its own credentials, and possibly cost, so it is **not proposed**. Hourly polling of the report marker is the design. The founder still gets normal GitHub notifications for each report comment.

## Threat model

| Threat | Control |
|---|---|
| Someone else triggers Claude | Coordinator-only (`actor` and `triggering_actor`), `user.type == "User"`, re-verified through REST |
| Another app authorized by the owner triggers Claude | Source-app allowlist, in the gate and again through REST, for both comments and the `claude-task` label (label events checked through the issue events API) |
| Tasks on unrelated issues or PRs | Issue allowlist; PR comments excluded |
| Accidental trigger by discussion text | Must start with `@claude` **and** carry `<!-- claude-task:v1 -->`; `<!-- no-claude -->` always wins |
| Recursion (reports triggering tasks) | Reports are posted by `github-actions[bot]` with `GITHUB_TOKEN` (GitHub does not start workflows from those), never start with `@claude`, always contain `<!-- no-claude -->`, and bots are excluded in the gate and the REST check |
| Duplicate execution (re-runs, duplicate deliveries) | Deduplication by source against the bot's own reports; a human pasting a marker doesn't count (author must be `github-actions[bot]`) |
| Runaway volume or quota use | One task at a time, a daily cap of 6 (owner-adjustable), 40 turns, a 40/50-minute timeout |
| Execution of comment text | The body reaches Claude only as the prompt, inside the sandbox. No workflow script interpolates comment or issue text; tests scan every `run:` block. Hostile body test: nothing runs |
| Secret exposure | No new secrets. The Claude token stays in the `claude-engineering` environment; the GitHub token in the agent job is read-only; subprocess env scrub and sandbox unchanged |
| Bypassing review or protections | Unchanged: drafts only, ruleset with 1 approval and code owners, no merge or approve calls (policy tests) |
| Spoofed or forged report | The report must be authored by `github-actions[bot]` with the marker; ChatGPT should ignore report-looking comments from anyone else |
| Check outage | Fail closed (`check_failed`): no run |

## Tests

`.github/claude-tests/bridge-tests.py` (49 checks) runs in the runner check. The step scripts are the real ones from `claude.yml`, with a stubbed `gh` and real `jq`; there is no network.
- **Gate (static):** marker, issue and app allowlists, the ChatGPT connector off by default, and no untrusted interpolation in any `run:` block.
- **"Still wanted?":** 28 cases covering the bridge off and on, the founder, the Claude app, other apps, non-coordinators, bots, the wrong issue, a missing marker, `no-claude`, a missing `@claude`, a deleted comment, duplicates (exact match), the daily cap (including skipped reports not counted and an invalid limit), fail-closed outages, and a hostile body that is not executed.
  - Label tasks: applied by the founder, through ChatGPT with the bridge off and on, through another app, by a non-coordinator, an unreadable events list, and re-runs.
- **Report:** 10 outcomes validated against the JSON schema, including quotes, backticks and `$(…)` in reasons, and non-numeric usage being dropped.

The existing suites still pass (publisher, policy, pipeline, exec trace).

## Cost

- **No new API charges, services or secrets.** Tasks use the existing Claude subscription, capped at 6 started tasks a day by default.
- Each task is about 2 minutes of runner time. The repository is public, so standard runners are free.
- The REST checks are a few API calls per task.

## Activation (founder only, after ChatGPT's review; nothing here is done by Claude)

1. Approve and merge this PR. Until step 3 it changes nothing for ChatGPT: its comments still can't trigger runs.
2. Amend `AUTONOMY.md` on `design/ai-collaboration` (protected branch, 1 approval) so that GitHub task comments from ChatGPT may start Claude under these controls.
3. Add the repository variable `CLAUDE_COMMENT_APPS = ["claude","","chatgpt-codex-connector"]`. Optionally also set `CLAUDE_DAILY_TASK_LIMIT` and `CLAUDE_TASK_ISSUES`. Removing the variable is the kill switch.
4. Authorize one controlled bridge test: a README-only task posted by ChatGPT. It confirms the event payload carries `performed_via_github_app` (the REST re-check enforces it either way) and the report end to end.

## Remaining blockers

1. **AUTONOMY.md conflict:** activation needs the founder's approval and the rules amendment in step 2.
2. **Payload field unverified:** `performed_via_github_app` in the webhook payload is unverified until a live run. The REST re-check is authoritative and fails closed.
3. **No push notification to ChatGPT:** the design is hourly polling, as above.
