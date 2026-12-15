# Level 3 development autonomy
Owner designated by user: Geovani Lopez. ChatGPT project director; Claude engineering; Perplexity research.
Standing authorization: routine design, scoped implementation, fixes, tests, research, draft PRs, isolated previews and validated integration into a non-production development branch. Continue independent tasks when blocked. Follow TOKEN_POLICY.md and existing security rules. This supersedes per-task approval requirements only for routine non-production work; no change to GitHub ownership or access rights.
Require owner approval for production merges/releases, production database changes, spending, major business/pricing changes, significant legal/privacy decisions and irreversible actions. Never bypass authentication or fabricate test results. Report blockers and continue independent work. Existing agent invocation requirements remain: GitHub task comments on Issue #12 start the Claude engineering workflow only through the reviewed bridge (".github/workflows/claude.yml"): coordinator-authored, from an allowlisted source app, starting with "@claude" and carrying "<!-- claude-task:v1 -->", unedited, deduplicated, capped per day, isolated, publishing draft PRs only. No other comment starts an agent. Do not configure paid or privileged unattended execution without approval.

## Scheduled autonomous development (amendment 1)
- **Roles.** ChatGPT is engineering director: it selects, assigns, reviews and verifies. Claude is lead developer: it implements and tests through the bridge. Codex is not an executor (see Codex).
- **Cadence.** ChatGPT reviews progress on Issue #12 hourly. It posts a progress note only when there is new progress, a review finding or a blocker.
- **What may be assigned.** Only approved, non-production roadmap items: the roadmap and Master Feature Register in `docs/plans/`, owner decisions recorded on #12, and corrections to Claude's own draft PRs.
  - One scoped task per comment, in the TOKEN_POLICY.md handoff format, on Issue #12. It starts with `@claude` and carries `<!-- claude-task:v1 -->`.
  - Never assign anything that needs an owner approval listed below.
- **Daily limit.** At most **6 Claude tasks in any 24 hours, corrections included**, and one at a time. This is enforced by the bridge (`CLAUDE_DAILY_TASK_LIMIT`, default 6). The owner may only lower the limit without a new amendment.
- **Verify before dependent work.** Dependent work starts only after the earlier task's machine-readable report shows all of the following:
  - `draft_pr_opened`;
  - patch validation `success`;
  - npm ci, typecheck, unit tests and build `success`;
  - ChatGPT's review of the diff is complete.
  Corrections and dependent work continue that draft with `<!-- claude-base:claude/issue-12-run-<id> -->`.
- **Review and correction.** ChatGPT reviews every draft PR's diff, test results and security impact, then accepts it or posts a correction task.
  - At most **2 correction rounds per task**; after that, the task is reported to the owner as blocked.
  - Never re-run a failed or skipped run to get around a refusal.
- **When blocked.** Record the blocker on #12 and continue with the next independent approved item.
- **Safeguards that stay in force:**
  - the bridge gate: coordinator, allowlisted app, unedited comment, task marker, Issue #12 only, deduplication, daily limit and verified correction bases;
  - draft PRs only, and agents never merge;
  - Claude has file edits only and no secrets in validation;
  - protected-path and database-file restrictions, and code-owner review;
  - TOKEN_POLICY.md and existing security rules.
- **Emergency stop** (owner):
  - `CLAUDE_COMMENT_APPS=[""]` stops ChatGPT-assigned tasks;
  - `CLAUDE_DAILY_TASK_LIMIT=0` stops all tasks;
  - disabling the `Claude engineering` workflow stops it too;
  - `<!-- no-claude -->` on a comment always prevents a run.
  Agents stop scheduling as soon as any of these is set.
- **Always requires owner approval** (never assigned or done autonomously):
  - production merges, releases or deployments, and turning a feature on in production;
  - any database change (migrations, schema, RLS, grants, data);
  - spending, paid services or higher quotas;
  - security changes (workflows, permissions, secrets, credentials, branch protection, these rules);
  - legal, privacy and pricing decisions.
- **Codex.** Codex execution is **disabled**.
  - It posts through the same app as ChatGPT, so ChatGPT must never post tasks for or on behalf of Codex.
  - Enabling Codex needs a separate owner authorization, its own task marker and reviewed file-ownership rules.
