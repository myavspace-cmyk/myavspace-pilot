# Development checkpoint (Dec 12, 2026, ROS draft)

| PR | Branch → base | Head | State |
|---|---|---|---|
| #23 Freelancer Phase 2 | `claude/freelancer-experience` → `main` | `f0eee86` | CI green; release candidate; needs independent approval |
| #25 Freelancer Phase 3 | `claude/freelancer-phase3` → #23 | `592a78c` | CI green |
| #26 Production phases 1–2 | `claude/production-experience` → #25 | `0c72d2e` | CI green |
| #29 Labor experience | `claude/labor-experience` → #26 | `669cc4f` | CI green (87/87); review fixes done |
| #31 Planner home | `claude/planner-experience` → #29 | `2113f22` | CI green; review fixes done |
| #32 Staff and integration | `claude/staff-experience` → #31 | `c25345a` | CI green (97/97) |
| #33 Branding Phase A | `claude/branding-a` → #32 | `da7f517` | CI green (102/102); code only |
| #34 Workspaces | `claude/workspaces` → #33 | `4e133b8` | CI green (109/109); ships off; migration not applied; local DB 10/10 |
| #35 Run of show | `claude/ros` → #34 | `9c93414` | CI green (113/113); ships off; migration not applied; local DB 42/42, rollback 8/8 |
| #36 Floor plans | `claude/floor-plans` → #35 | `321a9bd` | CI green (119/119); ships off; not applied/deployed/scheduled; local DB 75/75, concurrency 6/6, rollback 9/9 |
| #27 Landing | `claude/landing-redesign` → `main` | `69c6d55` | CI green; independent |
| #28 Proposals (docs) | `claude/proposals` → `main` | `3b678ca` | approved for draft implementation |
| #24 Bridge | `claude/bridge-v1` | `2238bff` | inactive; awaiting security review |
| #30 Token policy | `claude/token-conservation` → `design/ai-collaboration` | this PR | awaiting review |

**Release order:** #23 → #25 → #26 → #29 → #31 → #32 → #33 → #34 → #35 → #36. #27 and #30 are independent.

**Next:**
1. Branding Phase B (separate PR, ships off).
2. Floor plans activation needs approval of a new cleanup worker secret and Edge Function deploys.
3. Draft CI dry-run workflow PR; #32 staff-scope and #33 contrast checks.
4. Bridge stays inactive pending security approval.

**Rules in force:** no migrations, policy changes, spending or feature activation without approval. Feature flags stay off.

**Tests:** `npm run test:unit` (real React renders with fake Supabase). Layout QA: `tests/mock/render-shots.mjs <CI RENDER-HTML dir>`.
