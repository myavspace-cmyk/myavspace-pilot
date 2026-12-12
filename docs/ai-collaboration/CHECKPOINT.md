# Development checkpoint (Dec 12, 2026, RELEASE STANDBY: implementation frozen)

| PR | Branch → base | Head | State |
|---|---|---|---|
| #23 Freelancer Phase 2 | `claude/freelancer-experience` → `main` | `f0eee86` | CI green; release candidate; needs independent approval |
| #25 Freelancer Phase 3 | `claude/freelancer-phase3` → #23 | `592a78c` | CI green |
| #26 Production phases 1–2 | `claude/production-experience` → #25 | `0c72d2e` | CI green |
| #29 Labor experience | `claude/labor-experience` → #26 | `669cc4f` | CI green (87/87); review fixes done |
| #31 Planner home | `claude/planner-experience` → #29 | `2113f22` | CI green; review fixes done |
| #32 Staff and integration | `claude/staff-experience` → #31 | `c25345a` | CI green (97/97) |
| #33 Branding Phase A | `claude/branding-a` → #32 | `da7f517` | CI green (102/102); code only |
| #34 Workspaces | `claude/workspaces` → #33 | `ca9b37a` | CI green (113/113); review fixes done (write binding); ships off; local DB 10/10 + 13/13 |
| #35 Run of show | `claude/ros` → #34 | `994a083` | CI 122/122; remaining UI complete; local DB 56/56 |
| #36 Floor plans | `claude/floor-plans` → #35 | `a72bb7e` | CI 129/129; activation doc for founder |
| #37 Integration workflow | `claude/integration-ci` → #39 | `1da803a` | INACTIVE; digest-verified pulls, registries blocked before start, exact container set; 7 digests PENDING |
| #38 Branding B | `claude/branding-b` → #36 | `1afb2e9` | CI 136/136; rendered-surface QA 2,502 checks, 0 failures |
| #39 create_brief planner | `claude/brief-planner` → #38 | `dc0cf64` | CI 137/137; flag-gated; exact old behavior when off; local DB 18/18 |
| #40 Release candidate | `claude/release-candidate` → main | `025f32d` | CI 146/146; release package; flag recipe verified 9/9; DO NOT MERGE |
| #27 Landing | `claude/landing-redesign` → `main` | `69c6d55` | CI green; independent |
| #28 Proposals (docs) | `claude/proposals` → `main` | `3b678ca` | approved for draft implementation |
| #24 Bridge | `claude/bridge-v1` | `2238bff` | inactive; awaiting security review |
| #30 Token policy | `claude/token-conservation` → `design/ai-collaboration` | this PR | awaiting review |

**Release order:** #23 → #25 → #26 → #29 → #31 → #32 → #33 → #34 → #35 → #36 → #38 → #39 (#37 separate review; #40 = RC check). #27 and #30 are independent.

**Standby. No further development until approvals.**
- Waiting for: ChatGPT final technical review (full SQL/app security review); founder approvals for migrations
  (docs/release/RELEASE.md), floor-plans secret/deploys/schedule, spend cap, acceptance (docs/release/ACCEPTANCE.md).
- #37: seven official image digests (registries unreachable from development; needs founder decision), then approval
  and a first real-stack run.
- Test-account-only activation: status 'on', rollout_pct 0, allow_users = test ids (never 'off'+allow_users; not 'beta').

**Rules in force:** no migrations, policy changes, spending or feature activation without approval. Feature flags stay off.

**Tests:** `npm run test:unit` (real React renders with fake Supabase). Layout QA: `tests/mock/render-shots.mjs <CI RENDER-HTML dir>`.
