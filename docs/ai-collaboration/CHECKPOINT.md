# Development checkpoint (Dec 12, 2026, after review fixes and Branding B)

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
| #35 Run of show | `claude/ros` → #34 | `9ed4a30` | CI green (119/119); review fixes done; UI gaps tracked in PR; local DB 49/49, rollback 8/8 |
| #36 Floor plans | `claude/floor-plans` → #35 | `b3bf921` | CI green (126/126); activation doc for founder; local DB 75/75, 6/6, 9/9 |
| #37 Integration workflow | `claude/integration-ci` → #36 | draft | inactive (workflow-drafts/); needs review, SHA pins |
| #38 Branding B | `claude/branding-b` → #36 | `8f62346` | CI green (133/133); ships off; local DB 26/26, 7/7, parity 200/200 |
| #27 Landing | `claude/landing-redesign` → `main` | `69c6d55` | CI green; independent |
| #28 Proposals (docs) | `claude/proposals` → `main` | `3b678ca` | approved for draft implementation |
| #24 Bridge | `claude/bridge-v1` | `2238bff` | inactive; awaiting security review |
| #30 Token policy | `claude/token-conservation` → `design/ai-collaboration` | this PR | awaiting review |

**Release order:** #23 → #25 → #26 → #29 → #31 → #32 → #33 → #34 → #35 → #36 → #38 (#37 separate review). #27 and #30 are independent.

**Next:**
1. Await ChatGPT review of the #34–#38 fixes; #37 workflow review and activation decision.
2. #35 tracked UI gaps (CSV import, show sheet print, room assignment, delegation, time zone, room rename/delete).
3. Founder: cleanup secret and Edge deploys for #36 (not approved), spend-cap confirmation.
4. Signed-in visual acceptance deferred until all account designs are complete (founder instruction).

**Rules in force:** no migrations, policy changes, spending or feature activation without approval. Feature flags stay off.

**Tests:** `npm run test:unit` (real React renders with fake Supabase). Layout QA: `tests/mock/render-shots.mjs <CI RENDER-HTML dir>`.
