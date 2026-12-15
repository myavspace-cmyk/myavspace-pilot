# Automatic ChatGPT → Claude cycle: findings, remaining setup and non-production smoke test (2026-12-15)

## Findings
| Question | Answer | Evidence |
|---|---|---|
| Is there an unattended Claude runner? | **Yes, and it has worked.** It is `.github/workflows/claude.yml` on main: the official `anthropics/claude-code-action`, pinned. It has 4 isolated jobs (claude → validate → publish → report) plus a requeue job. | Runs 48708257326, 48779889299, 48827975826, 48928271816 (Dec 11–12): Claude, validate, publish and report all succeeded |
| On the existing subscription? | **Yes.** It uses `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) in the `claude-engineering` environment. No API key and no API billing. | Claude Code docs: the OAuth token authenticates with the subscription on Pro, Max, Ultra, Team and Enterprise plans |
| Cost | **$0 extra.** Standard runners are free on a public repository; Claude usage counts against the subscription's limits. There is a daily cap (default 6 tasks) and timeouts of 40 turns and 50 minutes. | — |
| Why ChatGPT's assignments don't start Claude | 1. **Every** ChatGPT comment carries `<!-- no-claude -->` and doesn't start with `@claude`, so the gate skips it. This is intentional and matches the policy. 2. Even without the marker, `AUTONOMY.md` says "GitHub comments do not start external agents", and the bridge that makes ChatGPT a trusted source (#24) is **not merged or enabled**. | The last 100 `Claude engineering` runs are all `skipped`. ChatGPT comments are `performed_via_github_app = chatgpt-codex-connector` (for example 7725331053). |
| Who posts what | Both agents post **as `myavspace-cmyk`**. ChatGPT posts through the `chatgpt-codex-connector` app; this interactive Claude session posts through the `claude` app. Only the app field tells them apart. | REST `performed_via_github_app.slug` |
| Codex later | Codex posts through the **same** `chatgpt-codex-connector` app, so the app alone **can't tell ChatGPT from Codex**. A Codex lane needs its own task marker and file-ownership rules first. | — |
| ChatGPT's side | The design reads Claude's results by **polling** #12 (reports carry `<!-- claude-report:v1 -->` JSON). ChatGPT itself must run on a schedule (a scheduled ChatGPT task) or be opened. Pushing to ChatGPT would need an external relay with new credentials, which is out of scope. | — |

**The interactive Claude session (this one) is a separate channel.** It is not started by GitHub events. The automated lane is the Actions runner. Its Claude has file-edit tools only (no git, npm or network), and validation runs in a separate job with no secrets.

## Rule files
| File | Branch | Path | Blob |
|---|---|---|---|
| AUTONOMY.md | `design/ai-collaboration` | `docs/ai-collaboration/AUTONOMY.md` | `ecd32ea` |
| TOKEN_POLICY.md | `design/ai-collaboration` | `docs/ai-collaboration/TOKEN_POLICY.md` | `18dd735` |
| CLAUDE.md | `design/ai-collaboration` | `docs/ai-collaboration/CLAUDE.md` | `ee1f195` |

The workflow loads them at run time from that branch and **fails closed** without them. They are not on main.

## The smallest secure implementation: PR #24 (revision 3)
**Built in revisions 1–2 and reviewed:**
- authenticated provenance: coordinator only, an explicit app allowlist, unedited comments, and the body hash bound to the event;
- issue allowlist (#12);
- an explicit task marker;
- a durable reservation before execution, to prevent duplicates;
- a daily cap, one task at a time, and no automatic retries;
- machine-readable reports;
- recursion protection;
- the existing isolated claude / validate / publish trust boundaries, unchanged.

**Added now (revision 3):**
1. **Correction cycle:** `<!-- claude-base:claude/issue-12-run-<id> -->` continues an open draft PR opened by the publisher. It is pinned to its head commit, accepted only if its `.github` tree equals main's, and stacked as a new draft PR. There are no force pushes and no writes to existing branches.
2. **No agent loop:** the default allowlist is `[""]` (posted directly). The interactive Claude session's `claude` app can never start a run.

**Tests:** bridge 76, pipeline 35, publisher 87, exec trace 6, workflow policy 58, all passing. `claude-runner-check.yml` runs them on the PR.

**Stop control:**
- set `CLAUDE_COMMENT_APPS` to `[""]` to stop ChatGPT-started tasks, or set `CLAUDE_DAILY_TASK_LIMIT` to `0` to stop every task;
- or disable the `Claude engineering` workflow (Actions → ⋯ → Disable);
- `<!-- no-claude -->` on any comment always wins.

## Remaining setup (owner actions; nothing here is done by an agent)
1. **Approve and merge #24.** It changes a workflow, which is a security change, so it needs the code-owner review (SondleyMAVS) and owner approval.
2. **Amend `AUTONOMY.md`** on `design/ai-collaboration` (repository rules: founder only). Replace "GitHub comments do not start external agents" with:
   > GitHub task comments on Issue #12 start the Claude engineering workflow only through the reviewed bridge (`.github/workflows/claude.yml`): coordinator-authored, from an allowlisted source app, starting with `@claude` and carrying `<!-- claude-task:v1 -->`, unedited, deduplicated, capped per day, isolated, publishing draft PRs only. No other comment starts an agent.
3. **Run the existing "Claude security self-test"** (Actions → Run workflow). This confirms the `CLAUDE_CODE_OAUTH_TOKEN` secret is still valid; the last successful use was Dec 12. Do not regenerate it unless the test fails.
4. After smoke steps A–C below pass with the founder posting directly, **set the repository variable** `CLAUDE_COMMENT_APPS` = `["","chatgpt-codex-connector"]`.
5. **ChatGPT:** stop adding `<!-- no-claude -->` to *task* comments only (keep it on every other comment). Use the task format in `README.md` and review reports on a schedule.

**Does not change:**
- branch protection and the ruleset;
- required reviews;
- the Vercel `claude/**` build switch-off;
- no production credentials in any job.

**Nothing new is needed:** no token, app, secret or spending.

## Non-production smoke test (run after steps 1–3)
Each step's expected result is checked on #12 and in the Actions run.

| # | Action | Expected |
|---|---|---|
| A | The founder posts **directly** (not through ChatGPT): `@claude Append one line "bridge smoke A <UTC time>" to docs/bridge/smoke-log.md. Nothing else.` plus a new line `<!-- claude-task:v1 -->` | A reservation comment, then claude → validate (typecheck, unit, build) → publish: a draft PR `claude/issue-12-run-<id>` → main that changes only that file. The report JSON has `status: published` and the run and head SHA. |
| B | Re-run that workflow run | Report `skipped_duplicate`; Claude doesn't start |
| C | Edit a copy of the task after posting, or post the same text with `<!-- no-claude -->` | Edited: `skipped_edited`. With the marker: the run is skipped and nothing is posted. |
| D | Set the variable (step 4). **ChatGPT** posts the same kind of task, "smoke D". | As in A, with `source_app: chatgpt-codex-connector` |
| E | ChatGPT reviews the draft PR from D and posts a correction task with `<!-- claude-base:claude/issue-12-run-<D's run> -->`, for example "also add a second line". | A new draft PR stacked on D's branch; the earlier PR is unchanged |
| F | A task with a bad base, for example `claude-base:claude/issue-12-run-1` | Report `skipped_bad_base` |
| G | ChatGPT acknowledges on #12 after checking the report's provenance (`README.md` "Hourly review") | The cycle is complete. Then close the smoke PRs without merging. |

**Throughout:** no merge, no deploy (Vercel is off for `claude/**`) and no database access. The cost is subscription usage only.
