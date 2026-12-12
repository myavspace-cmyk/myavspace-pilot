# Development checkpoint (Dec 12, 2026, 13:50 ET)

| PR | Branch → base | Head | State |
|---|---|---|---|
| #23 Freelancer Phase 2 | `claude/freelancer-experience` → `main` | `f0eee86` | CI green; release candidate; needs independent approval |
| #25 Freelancer Phase 3 | `claude/freelancer-phase3` → #23 | `592a78c` | CI green |
| #26 Production phases 1–2 | `claude/production-experience` → #25 | `0c72d2e` | CI green |
| #29 Labor experience | `claude/labor-experience` → #26 | `669cc4f` | CI green (87/87); review fixes done |
| #31 Planner home | `claude/planner-experience` → #29 | `2113f22` | CI green; review fixes done |
| #32 Staff and integration | `claude/staff-experience` → #31 | `c25345a` | CI green (97/97) |
| #33 Branding Phase A | `claude/branding-a` → #32 | `da7f517` | CI green (102/102); code only |
| #27 Landing | `claude/landing-redesign` → `main` | `69c6d55` | CI green; independent |
| #28 Proposals (docs) | `claude/proposals` → `main` | `f3f90e6` | revision 3 awaiting review; nothing implemented |
| #24 Bridge | `claude/bridge-v1` | `2238bff` | inactive; awaiting security review |
| #30 Token policy | `claude/token-conservation` → `design/ai-collaboration` | this PR | awaiting review |

**Release order:** #23 → #25 → #26 → #29 → #31 → #32 → #33. #27 and #30 are independent.

**Next:**
1. Proposals after final safeguard approval.
2. Bridge after security approval.
3. Final regression and stabilization.

**Rules in force:** no migrations, policy changes, spending or feature activation without approval. Feature flags stay off.

**Tests:** `npm run test:unit` (real React renders with fake Supabase). Layout QA: `tests/mock/render-shots.mjs <CI RENDER-HTML dir>`.
