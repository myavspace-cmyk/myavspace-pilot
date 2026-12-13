# Development checkpoint (Dec 12, 2026, Release A synced with main a432d42; STANDBY)

| PR | Branch → base | Head | State |
|---|---|---|---|
| #23 Freelancer Phase 2 | `claude/freelancer-experience` → `main` | `fb92b10` | CI green; release candidate; needs independent approval |
| #25 Freelancer Phase 3 | `claude/freelancer-phase3` → #23 | `8475561` | CI green |
| #26 Production phases 1–2 | `claude/production-experience` → #25 | `5a3d7a4` | CI green |
| #29 Labor experience | `claude/labor-experience` → #26 | `b000f5b` | CI green (87/87); review fixes done |
| #31 Planner home | `claude/planner-experience` → #29 | `466c995` | CI green; review fixes done |
| #32 Staff and integration | `claude/staff-experience` → #31 | `3efda86` | CI green (97/97) |
| #33 Branding Phase A | `claude/branding-a` → #32 | `088fe02` | CI green (102/102); code only |
| #34 Workspaces | `claude/workspaces` → #33 | `1611112` | CI green (113/113); review fixes done (write binding); ships off; local DB 10/10 + 13/13 |
| #35 Run of show | `claude/ros` → #34 | `d5fc923` | CI 122/122; remaining UI complete; local DB 56/56 |
| #36 Floor plans | `claude/floor-plans` → #35 | `8326c0c` | CI 129/129; activation doc for founder |
| #37 Integration workflow | `claude/integration-ci` → #39 | `291c8dc` | INACTIVE; digest-verified pulls, registries blocked before start, exact container set; 7 digests PENDING |
| #38 Branding B | `claude/branding-b` → #36 | `6631055` | CI 136/136; rendered-surface QA 2,502 checks, 0 failures |
| #39 create_brief planner | `claude/brief-planner` → #38 | `0d272ca` | CI 137/137; flag-gated; exact old behavior when off; local DB 18/18 |
| #40 Release candidate | `claude/release-candidate` → main | `57476b5` | CI 146/146; release package; flag recipe verified 9/9; DO NOT MERGE |
| #27 Landing | `claude/landing-redesign` → `main` | `af53096` | CI green; independent |
| #28 Proposals (docs) | `claude/proposals` → `main` | `3b678ca` | approved for draft implementation |
| #24 Bridge | `claude/bridge-v1` | `2238bff` | inactive; awaiting security review |
| #30 Token policy | `claude/token-conservation` → `design/ai-collaboration` | this PR | awaiting review |

**Release order:** #23 → #25 → #26 → #29 → #31 → #32 → #33 → #34 → #35 → #36 → #38 → #39 (#37 separate review; #40 = RC check). #27 and #30 are independent.

**Standby. Release A synced with main a432d42 (CODEOWNERS kept); all 8 heads CI green; #27 conflict resolved.**
- Merge sequence (Issue #12): #23 merge commit → retarget #25 to main → ... → #33; #27 independent. No squash/rebase.
- Merging to main deploys production on Vercel. Advanced stack #34–#40 needs re-sync after Release A lands.
- Pending: code-owner approvals, ready-for-review, acceptance; advanced-feature approvals as before.

**Rules in force:** no migrations, policy changes, spending or feature activation without approval. Feature flags stay off.

**Tests:** `npm run test:unit` (real React renders with fake Supabase). Layout QA: `tests/mock/render-shots.mjs <CI RENDER-HTML dir>`.
