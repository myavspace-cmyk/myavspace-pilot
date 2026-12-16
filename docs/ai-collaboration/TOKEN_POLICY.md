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


## Proposed Codex handoff supplement (effective only with approved AUTONOMY amendment 2)
Use existing handoff and completion formats. Add agent=Codex, unique task ID, exact pinned base SHA, exact allowed paths, reservation reference, stop status and zero-skip acceptance criteria where applicable. Include `<!-- codex-task:v1 -->` and `<!-- no-claude -->` in tracking comments; neither launches Codex. Owner starts the session manually. Never use the Claude trigger marker. One active implementation reservation across agents initially; no overlapping paths or branch ownership. Report actual tests, skipped tests, failures, changed paths, draft PR head and usage if measured. Stop on scope ambiguity, protected files, quota exhaustion or unknown reservation state. No new spending. Director independently verifies before releasing reservation or assigning dependent work. With amendment 2a: the reservation reference is the single-use reservation ID (separate from the task ID), and the handoff also records the time of the live stop check, the result of the public ownership check (with a linked disposition for every reviewed pinned source and every reconciled inactive overlapping draft), the owner attestation and the director reconciliation. Never cite a Claude status run as authorization for Codex work.
