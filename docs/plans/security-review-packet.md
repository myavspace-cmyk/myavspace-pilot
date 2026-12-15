# Security review packet: V1 migrations (2026-12-15; sequence D1–D5 as in the V5 release package)

**For independent review, in the founder's priority order (item 4).** Nothing has been applied anywhere real.
All results are from a local throwaway Postgres with the full application schema and fictional seed data. Raw outputs are in [pilot-release-evidence/](pilot-release-evidence/).

## 1. Migration 0: client finance privacy (#62 `f38f9c6`, `financial-privacy.migration-draft.sql`)
**What it changes:**
- **New tables:** `finance_access_grants` and `finance_access_log`. RLS is on, with one select policy each. `authenticated` has SELECT only; anon has nothing.
- **New functions:**
  - `sees_client_finance` and `writes_client_finance` (access checks);
  - `set_finance_access` (admin grant or revoke, with a reason; no self-grant);
  - `is_inhouse_tech_user` (internal: no execute for `authenticated` or anon).
- **Replaced functions** (same signatures; access checks added): `save_quote`, `save_invoice`, `set_invoice_status`, `respond_quote_request`, `propose_change`, `add_change_position`, `event_money`, `action_items`, `notify_org`.
- **Policies:** RLS for quotes, invoices, quote and change revisions, quote requests and finance activity now requires `sees_client_finance`.
- **Preflight:** 9 function hashes and 6 policy hashes from production (read-only), plus an "already applied" check. Each tampering case stops the whole transaction.

## 2. Migration 0b: crew pay and roster notes (`crew-compensation-privacy.migration-draft.sql`)
**What it changes:**
- **New tables:** `payroll_access_grants` and `payroll_access_log` (same model as migration 0).
- **Labor department for labor companies:** existing members are backfilled into it, and new members join through the `trg_membership_labor_default` trigger (internal function).
- **Functions:**
  - `sees_crew_pay` and `sees_roster_notes` (access checks);
  - `set_payroll_access` (admin grant or revoke, with a reason);
  - `set_member_department`;
  - `my_roster_terms` (own rate only);
  - replaced: `labor_crew`, `crew_invoice_senders`, `create_crew_invoice`, `set_crew_invoice`.
- **Grants:** `labor_roster.default_rate` and `rate_unit` column SELECT is revoked from `authenticated`.
- **Preflight:** 7 function hashes, 4 policy hashes, the `labor_roster` column grants, the `memberships` triggers, and an "already applied" check.

## 3. Company branding (#74 `0b4b922`)
See [company-branding.md](https://github.com/myavspace-cmyk/myavspace-pilot/blob/claude/company-branding/docs/plans/company-branding.md):
- **Database:** one table and one validated admin function.
- **Storage:** a private bucket with read, upload and delete policies; delete never removes the logo in use.
- **Results:** 52/52 isolation checks, now also run **after** 0 and 0b (`branding.txt`).

## 4. Automated audit after all three (`secdef-audit.txt`, `rls-audit.txt`, `grant-audit.txt`)
| Check | Result |
|---|---|
| Every SECURITY DEFINER function created or replaced by 0, 0b or branding (24) has `search_path=""` | 24/24 |
| None is executable by anon | 24/24 |
| Internal helpers (`is_inhouse_tech_user`, `notify_org`, `trg_membership_labor_default`) are not executable by `authenticated` | 3/3 |
| RLS on, with policies, for every finance, pay, grant, log and branding table (14 tables) | 14/14 |
| anon SELECT on any of those 14 tables | none |
| `authenticated` INSERT, UPDATE or DELETE on any of those 14 tables (all writes go through checked functions) | none |

## 5. Behaviour, by account (read, write and pay suites)
- **Client finance after 0:**
  - in-house technicians, a technician who is also a rival admin, the labor company and freelancers: 0 quotes, invoices, revisions, requests or finance activity; `event_money` is refused;
  - admin, office, labor department and planner: unchanged.
- **Writes:**
  - every technician finance write is refused, through functions and directly on tables;
  - grants need an admin and a reason; no self-grant; a rival company's admin is refused.
- **Pay after 0b:**
  - direct reads of `labor_roster` rates are denied for everyone;
  - a technician sees only their own rate;
  - a payroll grant gives colleagues' rates but never notes;
  - revoking a grant, or leaving the company, removes access at once;
  - labor companies follow the same rule.
- **Results:** identical to the earlier approved results (write and pay suites).

## 6. Intermediate stages: no step exposes more than today (item 5)
Exposure is measured at the database: what each account can read through the API with its own sign-in. That is the real boundary, because the app's own checks are defence in depth.

| State (in deploy order) | Client finance | Crew pay and notes | Evidence |
|---|---|---|---|
| S0 today (old app, today's database) | Exposed to technicians, the labor company and freelancers (pre-existing) | Exposed to technicians (pre-existing) | `read-rel_before`, `pay-rel_before` |
| S1 new app, today's database | Database as S0. **App:** technicians are refused the money page and finance UI (fail closed while `sees_client_finance` is missing). | As S0 | unit and render tests |
| S2 + migration 0 | **Closed** | As S0 (not widened) | `read-st_0`, `pay-st_0` |
| (0b before 0) | **Not possible:** 0b's preflight refuses unless 0 is applied as reviewed (section 8) | | `pay-strict` |
| S3 0 + 0b | Closed | Closed | `read-rel_after`, `pay-rel_after` |
| S4 + branding | Unchanged from S3 | Unchanged | branding 52/52 after 0 and 0b |
| Rollback: old app on the S3 database | Closed (the database protects) | Closed | `rpccompat-main-on-after-schema`: no new failures |

- **Inside a migration:** each file is one transaction, so there is no partial state.
- **Switches:** every new feature stays off through all of these states.
  - `access_admin` must not go on before S3. Before then, its screen shows no controls and its actions refuse.
  - `company_branding` is safe in any state.

**Recommended order: S0 → S1 → S2 → S3 → S4.** App first gives the UI protection at once; migrations follow in the same window.

**Strict order:** 0b refuses to run before 0 (section 8). The earlier test of 0b alone (`read-st_b`, `pay-st_b`) showed that even that order would not have widened exposure.

## 7. Merging #55 cannot apply migrations to production (item 6)
- **What #55 contains:** 72 migration files whose versions exactly equal production's 72 applied versions (checked against `list_migrations`, read-only).
  - Even a `supabase db push` would find nothing new.
- **No automatic migration on merge:**
  - **History shows none:** main already holds 40 migration files whose versions are **not** in production's history. They were merged from Dec 6 onward and never applied. Any automatic "deploy to production on merge" would have applied them or recorded them.
  - **No GitHub signal:** no Supabase check runs or bot comments appear on any PR or commit, including PRs that touch `supabase/`.
  - **Nothing in the repository applies migrations:** no workflow runs migrations; Vercel builds with `next build`; `vercel.json` has no database step.
- **One residual check for the founder (one click):** Supabase shows a default branch record (created Dec 4), so branching was enabled once. Supabase dashboard → Project Settings → Integrations → GitHub: confirm the repository is not connected, or that "Deploy to production" is off. This setting can't be read with the tools here.

## 8. Addendum (2026-12-15, rev 2): fresh review requested
| Change | Evidence |
|---|---|
| **0b strict order** (#62 head `b3ecd32`): the preflight refuses unless migration 0 is applied exactly as reviewed (both tables, plus hashes of `sees_client_finance`, `writes_client_finance` and `set_finance_access`) | 0b alone is refused with nothing applied. A changed `sees_client_finance` is refused. 0 then 0b applies cleanly. Pay suite identical to the approved results (`pay-strict.txt`). |
| **#48 show-notes guard** (additive: one SECURITY DEFINER function, `search_path=""`, no anon execute) | Its own concurrency suite: 22/22 (Postgres 16). Applied before 0, 0b and branding in the V1 chain. Finance reads unchanged. |
| **Stage 1 time zones** (with #48, 0, 0b and branding already applied) | Every event and open brief has a zone. The pilot's 7 events and 1 open brief equal the reviewed mapping (read-only, re-checked today); Cedar Point Gala is America/Denver. Planner checks are in `stage1-zone.txt`: a brief without a zone can't be awarded; only the planner can set the zone; invalid and blank zones are refused; an event can't lose its zone. The write and finance read suites are unchanged with stage 1. |
| **Whole V1 chain** (#48 → 0 → 0b → branding → stage 1) | Every SECURITY DEFINER function in the schema has `search_path=""` (0 exceptions). Branding 52/52 on the chain (`branding-v1.txt`). The release tree's RPC calls all resolve except main's 13 known checker false positives and the switch-gated `event_readiness` (`rpccompat-v1-full-chain.txt`). |

## 9. Whole-sequence audit, D1–D5 (2026-12-15)
**Functions:** comparing today's full schema with the full V1 chain (`v1-function-audit.txt`):
- the sequence adds 17 functions and replaces `create_brief`'s signature;
- **SECURITY DEFINER functions executable by anon: 17 before, 17 after, 0 new.**

**Finding (low), fixed in the stage 1 draft (#46):** two stage 1 helpers kept Postgres's default PUBLIC execute.
- `call_span` (a pure time calculation; anon would still have failed on `local_instants`): now revoked from public and anon, granted to `authenticated` only.
- `trg_valid_time_zone` (trigger only): revoked from everyone.
- **Retested:** invalid zones are still refused when a planner saves (the trigger fires under `authenticated`); anon gets "permission denied"; finance reads and the write suite on the hardened chain are identical to the approved results.

**Requested from ChatGPT:**
1. Fresh review of #62 `b3ecd32`. Its only change since the reviewed `f38f9c6` is the strict-order block in 0b's preflight, plus documentation.
2. Review of D1–D5 as one sequence, using sections 1–9.
