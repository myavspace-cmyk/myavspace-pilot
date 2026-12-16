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


## Proposed amendment 2 — Codex (owner authorized proposal; effective only after independent review and owner merge)
- Codex may implement approved non-production roadmap tasks, fixes and tests, and publish draft PRs only. This supersedes the Codex execution prohibition above only for the manually initiated, owner-authorized Codex sessions described here. All other safeguards remain unchanged.
- ChatGPT remains director; Claude retains its existing bridge and quota. Codex has no automatic GitHub trigger. The owner starts Codex in its own interface with a reviewed handoff. The dedicated marker `<!-- codex-task:v1 -->` is a tracking marker only, not an execution trigger. Never include the Claude task marker in a Codex handoff. Shared connector identity is not proof of agent identity. All Codex coordination comments carry `<!-- no-claude -->`. No agent may impersonate another.
- Before work, director records unique task ID, owner, pinned base SHA, exact allowed file paths, dependencies, acceptance tests and reservation on #12. Check active Claude and Codex reservations and open draft ownership; if unknown or overlapping, stop. Initially allow one active implementation task across both agents; no automatic Codex scheduling. Release reservation only after confirmed completion or cancellation. No edits to another agent's branch; use a new `codex/` branch from reviewed base. Any scope expansion requires a new reviewed reservation.
- Initial proposed Codex scope: existing E2E test files under tests/e2e/ identified by the audit, with exact paths approved before work. Claude retains existing draft branches including #49 and #75. Codex may propose test-only changes on a separate branch based on the pinned reviewed #49 head; no direct edits to #49 or #75. No weakening assertions, skips, security gates or zero-skip acceptance criteria.
- Protected paths, workflows, database files, migrations, credentials, policy and security controls remain prohibited for autonomous edits. No production access or real customer data in tests. Use existing resources only; no new spending or quota increases.
- Director verifies full diff against reserved paths, actual test evidence, base/head, security impact and integration before accepting. Draft PR only; at most two correction rounds, then escalate. No dependent work until required tests and independent review pass. Never claim unrun tests passed.
- Owner may stop Codex at any time by cancelling its session or recording a stop on #12; director checks stop and reservations before each handoff. Unknown status means no handoff. Existing Claude stops remain unchanged; a project-wide owner stop halts both. No automated Codex bridge until a separate reviewed and owner-approved security amendment establishes enforceable identity, deduplication, quota and stop controls.
- All production merges, deployments, activation, any database change, spending and security changes remain separately owner-approved. This amendment itself does not authorize those actions.

## Proposed amendment 2a: manual Codex reservations (owner-approved proposal, #12 7775554083; effective only after independent review and owner merge)
A clarification of amendment 2. Until this is merged, the existing rules stay in effect.

- **Scope.** This applies only to Codex sessions that the owner starts manually under amendment 2. It changes no other rule.
- **Separate from Claude's dispatch controls.** Claude's dispatch controls (the bridge status artifact, `verify.py` and the "each status authorises at most one dispatch" rule in `docs/bridge/STATUS.md`) govern Claude bridge dispatch only.
  - A manual Codex reservation never consumes, reuses or marks a Claude status run.
  - It never infers that Claude's historical dispatch ledger has been cleared.
  - Claude dispatch stays paused until its own existing ledger controls are verified.
- **What the director records on #12 before each handoff,** in one reservation comment carrying `<!-- codex-task:v1 -->` and `<!-- no-claude -->`:
  1. **Reservation ID:** a reservation ID separate from the task ID. The task ID may already appear in proposals and reviews. The reservation ID must never have been issued for any earlier reservation; it is issued once and never reused, even after cancellation.
  2. **Assignment:** the task ID and the amendment 2 fields (owner, pinned base SHA, exact allowed paths, dependencies, acceptance tests).
  3. **Live stop status:** checked at the time of the handoff, with the time recorded.
     - No project-wide owner stop and no Codex stop is recorded on #12. An actual project-wide stop always blocks the handoff.
     - The newest Claude status (for example `stop-0`) may be noted for awareness only. It is not an authorization dependency for manual Codex work, reading it neither uses nor authorizes a Claude dispatch, and Claude dispatch stays paused as stated above.
  4. **Fresh public ownership check:**
     - No other active Claude or Codex reservation on #12 is still open (one active implementation reservation across both agents).
     - Every open PR, draft or branch that touches an allowed path is listed with a linked disposition. It is either the **reviewed pinned source** of the task (for example #62 at its pinned SHA for D2/D3), or an **inactive overlapping draft** that the director has explicitly reconciled, with no active owner. Neither kind of branch is edited.
     - Any other overlap, or any active or conflicting ownership, blocks the handoff.
     - The new `codex/` branch name must not exist on the remote yet.
  5. **Owner attestation:** the owner states explicitly, on #12 or in the director's chat with the owner (recorded verbatim on #12), that no private, unrecorded implementation by any agent is in progress. This is an attestation, not proof of history.
  6. **Director reconciliation:** every earlier reservation and claim on #12 is closed as completed, cancelled or released, with links. Anything unresolved is listed.
- **Unknown or conflicting means stop.** No handoff if any of the following is unknown, conflicting or unresolved:
  - stop status;
  - an earlier reservation or claim;
  - the owner attestation;
  - path or branch ownership without a linked disposition under check 4.
  Record the blocker instead.
- **Release.** A reservation ends only with a #12 comment that quotes its ID and records completion (draft PR head and tests) or cancellation. A new task needs a new ID and fresh checks 3–6.
- **Unchanged:**
  - exclusive task ownership and the one-active-task limit;
  - emergency stops (Claude stops, Codex stop, project-wide stop);
  - protected paths, workflows, database files, migrations, credentials and security controls stay out of autonomous scope;
  - independent non-author security review;
  - quota limits;
  - draft PRs only;
  - every production, database, activation, spending and security approval.
