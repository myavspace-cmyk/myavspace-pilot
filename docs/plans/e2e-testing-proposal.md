# Proposal: secure automated end-to-end (E2E) testing

Status: **proposal for ChatGPT review and owner approval.** No infrastructure, credentials, workflows or spending have been created.
Director's preference: **Option B, a secure automated E2E pipeline.** Option A (signed-out production checks plus pre-merge render and role tests) remains the interim gate. It is **not** complete authenticated testing.

## 1. Where we are
- **What exists:** `tests/*-check.mjs` has 23 Playwright browser checks plus `tests/run.mjs`.
  - They sign in as fictional `@example.com` accounts with **one shared password** (`PILOT_PW`, in a local `.env.test`) against a deployed URL.
  - Some checks **write to pilot data**.
  - There are no CI jobs and no stored secrets. They're run by hand.
- **Gaps:**
  - one shared password across all test roles;
  - tests run against the live pilot database;
  - writes leave data behind;
  - not every role or workflow is covered;
  - Riley's password no longer matches `PILOT_PW` (reset 2026-12-14).
- **Already built (inactive):** **#37** is a hardened, secretless local Supabase stack for GitHub Actions. It has a pinned and verified CLI, pinned image digests, unique per-run stacks, loopback-only URLs and per-run cleanup. Only its database-level tests exist so far.

## 2. Recommended design: two tiers
### Tier 1: full E2E in CI on a throwaway stack (the main gate)
| Part | Design |
|---|---|
| Environment | Each run inside GitHub Actions: #37's local Supabase stack (Docker), with **all** repo migrations applied, plus `next build && next start` against it on `localhost`. Nothing touches the pilot or production. |
| Browser automation | **Playwright** (already used). Projects: desktop Chromium 1366×900, tablet 820×1180, phone (iPhone-class WebKit 390×844 and Pixel-class Chromium). Light and dark via `colorScheme`. |
| Test data | A seed script creates a **fresh fictional world each run**: planner company, production company (admin, office member, Labor dept member, Warehouse dept member, in-house tech), labor provider (admin, coordinator), freelancers, a dual-role account and a MAVS admin. Shows at every stage; inventory, kits and a rental vendor. |
| Credentials | **None stored.** The seed generates a random password per run, in memory only (masked in logs), and creates accounts through the local stack's own admin API. The keys are the throwaway stack's own local keys, which exist only inside the job. **No pilot or production secret is ever in CI.** |
| Permission isolation | Each role has its own account and browser context. Negative tests for every role: direct URLs and API calls into another company's or role's data must be refused, for example gear without `sees_gear`, quotes of another production company, another freelancer's notes, and admin pages. |
| Cleanup | The stack is destroyed at the end of every run (#37's per-run naming), so nothing persists. Screenshots, traces and videos are kept as job artifacts (7-day retention) only on failure. |
| Triggers | `pull_request` to `main` and `design/ai-collaboration`, plus a nightly run on `main`. **No secrets**, so fork pull requests are safe. |
| Gate | Starts as a **non-required** check (`e2e`). It becomes **required** in the ruleset (owner change, like `build`) after 2 weeks of stable runs. |

### Tier 2 (optional, later): signed-in production smoke after each deploy
- Read-only, signed in, against `myavspace-pilot.vercel.app` with **dedicated fictional smoke accounts** (one per role, separate passwords, minimum permissions).
- Their credentials live only in a **GitHub Environment `production-smoke`** with **required reviewers** (owner or SondleyMAVS). It runs only on `push` to `main`, never on pull requests, and is never readable by PR code.
- Strictly **read-only checks**: page loads, dashboards render, no error banners. No writes, so no cleanup.
- Needs owner approval for: creating the accounts (a production database change), creating the GitHub Environment and secrets, and the workflow.

## 3. Workflow coverage (Tier 1)
1. **Planner → production → labor → technician:**
   - planner brief and quote request;
   - production company quotes, then a change request;
   - planner approves;
   - production creates positions and routes them to the Labor department or provider;
   - the coordinator sends offers, and the freelancer accepts;
   - a call change is acknowledged;
   - day-of check-in, then hours submitted, reviewed and approved;
   - crew, labor and planner invoices recorded (billing off);
   - wrap and recap notes.
2. **In-house staff:** own bookings and hours only; no crew invoices; refused on office pages.
3. **Warehouse:** inventory and kits, gear list from a kit, shortage shown, rental request to another company, offer, delivered, returned, wrap check-in.
4. **Freelancer:** dashboard, offers, schedule, notifications, history notes, including the stale-save refusal from #48 once merged.
5. **Signup and admin:** each signup path, joining a company with admin confirmation, MAVS admin landing editor (draft, preview, publish, restore) on the throwaway stack.
6. **Layout:** each role's home and key pages on all viewports, with the overflow, 4px-corner and contrast checks from `render-shots`.

## 4. Cost and infrastructure
| Item | Cost |
|---|---|
| GitHub Actions minutes (public repository) | **$0** (standard runners are free for public repos). Estimate: 12–20 min per run. |
| Supabase | **$0.** The local stack runs inside the job, so no branch or project is needed. (A Supabase preview branch instead would be about $0.01344/hour while it exists.) |
| Vercel | **$0.** The app is built and served inside the job, with no extra deployments. |
| Tier 2 | $0 extra. Production already exists. |
| Artifacts | Within free storage (failures only, 7 days). |

## 5. Approvals needed (nothing done yet)
1. **Workflow activation:** promote #37's draft workflow to `.github/workflows/` and add the Playwright E2E job. That's a workflow change, so it needs owner approval.
2. **Making `e2e` a required check:** a ruleset change by the owner, after a stability period.
3. **Tier 2 only:**
   - create the fictional smoke accounts in production (database change);
   - create the GitHub Environment, its secrets and required reviewers (security approval).

## 6. Delivery plan
| Step | What | Needs |
|---|---|---|
| 1 | Seed script and a role-account factory for the local stack, plus 3 core flows (planner→production→labor→freelancer, warehouse and rentals, freelancer home), run locally | Nothing (code only, inactive) |
| 2 | E2E job wired to #37's stack as a **draft** workflow file; reviewed with #37 | Director review |
| 3 | Activate it as a non-required check | **Owner approval** (workflow) |
| 4 | Full workflow and permission matrix; all viewports | Nothing |
| 5 | Make it required | **Owner** (ruleset) |
| 6 | Optional Tier 2 production smoke | **Owner** (accounts, environment, secrets) |

Until step 3 is approved, Option A stays the gate, and signed-in verification is listed as a known limitation in every release report.
