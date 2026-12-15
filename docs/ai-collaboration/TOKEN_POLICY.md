# MyAVSpace AI Token Efficiency Protocol

- GitHub is the shared source of truth. Read relevant instructions and changed files only; reuse existing documentation and components.
- ChatGPT owns planning, design and review; Claude owns implementation and tests; Perplexity owns targeted sourced research. Avoid duplicated work except necessary independent review.
- Use the lowest-cost capable model available; escalate for complex reasoning, security or difficult bugs. Model selection remains under user control.
- One scoped issue per task; specify objective, scope, references, acceptance tests and approval requirements. Report changed files, tests, blockers, PR and next action. Link rather than repeat content.
- Use targeted searches, diffs, bounded logs, scripts and deterministic tests. Summarize context at milestones; start fresh when useful. Avoid repeated unsuccessful attempts; escalate blockers.
- Track actual usage where available; do not invent token counts or savings. Establish a baseline before setting numerical targets. Report cost/usage by provider where measurable; subscription quotas may differ.
- Never skip security, authorization, RLS, correctness or required tests to save tokens. No paid services, production merges or deployments without owner approval. Do not expose secrets or private data.
- Claude: use context management and appropriate model selection where supported. Perplexity: concise dated findings with primary sources, uncertainties and costs. ChatGPT: review diffs and relevant context, consolidate decisions and prioritize tasks.

## Handoff format
Task / owner / priority / objective / scope / references / acceptance tests / approval.

## Completion format
Task / status / changed files / test results / blockers / PR or research link / next action / measured usage if available.

## Token Conservation Mode (founder, Dec 12, 2026: 100 additional usage credits)
Applies on top of the rules above. Quality, security, authorization and required tests are never reduced to save tokens.

- **Models:**
  - routine coding, UI, fixes and tests use a mid-tier model (Sonnet);
  - complex architecture, security and hard bugs use the top tier (Opus);
  - simple tasks use the smallest model where supported (Haiku);
  - no unnecessary upgrades.
  - *Limitation:* the founder chooses the model per session. Claude can't switch models itself and reports which tier the task needs.
- **Context:**
  - read only the files and diffs the task needs; no repository-wide scans;
  - use bounded log excerpts (failures only) and avoid full screenshots or files when an excerpt is enough;
  - reuse approved architecture and decisions;
  - keep one concise checkpoint, `docs/ai-collaboration/CHECKPOINT.md` (branch heads, open PRs, next tasks), so a new session can resume without rebuilding history.
- **Development:**
  - implementation before explanation;
  - reuse existing components, styles and database functions; batch related changes; no rebuilding of working features and no duplicate components or documents;
  - ChatGPT owns architecture, research and review.
- **Testing:**
  - targeted tests while building; the full regression suite at release checkpoints;
  - automated tests in GitHub Actions;
  - read failure logs only.
- **Reporting:**
  - short reports on Issue #12: completed work, commit SHA, tests, usage, blockers, next step;
  - no repeating earlier reports;
  - no waiting for unnecessary founder approvals. Required approvals (GitHub review, migrations, spending, activation) are unchanged.
- **Usage:**
  - use the included subscription allowance first;
  - report measurable usage after each major phase;
  - notify ChatGPT and the founder at 25%, 50%, 75% and 90% of the additional credits used;
  - keep the last 10 credits for critical fixes and release stabilization;
  - no credit purchases and no automatic purchases;
  - no uncontrolled retries or recursive agent runs.
  - *Limitation:* Claude can't read the credit balance. The founder or ChatGPT provides the balance at each checkpoint, and Claude reports only measured figures, never invented token counts.
- **Budget targets** (targets, not enforced limits; in credits):
  | Area | Credits |
  |---|---|
  | Account redesigns | 20 |
  | Run of show and floor plans | 25 |
  | Workspace switching | 15 |
  | Branding and customization | 10 |
  | Communication bridge | 5 |
  | Integration and testing | 15 |
  | Emergency reserve | 10 |
- **Priority order:**
  1. Labor Department and Labor Provider experiences;
  2. Event Planner experience;
  3. Internal Staff experience;
  4. shared integration;
  5. the four approved structural features (after safeguard approval);
  6. the communication bridge (after security approval);
  7. final integration, regression testing and stabilization.
