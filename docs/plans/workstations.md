# Account workstations: audit, UI plan and changes that need approval

Requested by the owner on Issue #12, 2026-12-28. Status: **UI prepared behind a switch that is off; no database or permission change made.**

## Target hierarchy
| Primary workstation | Subaccounts |
|---|---|
| Freelancers | — |
| Staff | — |
| Labor Providers | Account Executive |
| Production | Account Executive, Labor Department |
| Event Planners | — |
| Platform Administration | Super Admin, Account Executive |

## 1. Audit: what exists today (main `28db391`, production database read-only)
| Workstation | How the app knows today | Dashboard today | Status |
|---|---|---|---|
| Freelancers | No company membership (`isFreelancer`), not on a company staff roster | `FreelancerHome`, switch `freelancer_home` rules in `showFreelancerHome` | **Exists** |
| Staff | Freelancer on a company's staff roster (`labor_roster.staff`, `is_inhouse_tech`) | `FreelancerHome` with company scope, switch `staff_home` (off) | **Exists, dashboard off** |
| Labor Providers | Membership in an org of kind `labor` | `CrewDeskHome kind="labor"`, switch `crew_desk_home` (off) | **Exists, dashboard off** |
| Production | Membership in an org of kind `production` | `ProductionHome`, switch `production_home` (off) | **Exists, dashboard off** |
| Labor Department (under Production) | `memberships.department = 'labor'` in a production org (phase 1a) | `CrewDeskHome kind="department"` for non-admin members, switch `crew_desk_home` | **Exists**: already a department of Production |
| Event Planners | Membership in an org of kind `planner` | `PlannerHome`, switch `planner_home` (off) | **Exists, dashboard off** |
| Platform Administration → Super Admin | `admin_members` role `super_admin`, re-verified sessions (`admin_require_super`) | `/admin` overview | **Exists** (other admin roles: account, billing, content, support) |
| Platform Administration → Account Executive | `ae_staff` grant by a Super Admin to an approved **internal staff** account (`ae_eligible`); `ae_access()` | `/account-executive` (platform sales pipeline to production companies) | **Exists** behind switch `account_executives` |
| Labor Providers → Account Executive | — | — | **Missing** |
| Production → Account Executive | — | — | **Missing** |

Checks done by reading the code and functions:
- **Platform AEs do not inherit Super Admin.** `ae_can`/`ae_access` read only `ae_staff` plus eligibility. Admin pages and functions require `admin_members` and `admin_require_super`/permission checks, which an AE grant never sets.
- **Removing platform AE access keeps the account and history.** `ae_set_staff(..., false, ...)` flips `active` and keeps the row, `ae_assignments` and the immutable `ae_activity` and admin audit logs.
- **Platform AEs are platform-scoped.** The sales pipeline and quotes are limited to the AE's own claimed accounts (`sales_accounts.owner_id = auth.uid()`).

## 2. Gaps
1. **No company-level Account Executive.** Production companies and labor providers cannot assign their own AEs, and nothing scopes an AE to one company. This needs new tables and functions (section 4).
2. **Super Admin cannot manage company AEs.** This follows from gap 1.
3. **Workstations are not shown in the menus.** Platform items (MAVS Admin, Account Executive) sit in the same flat list as company items. Addressed by this PR's UI, behind the `workstations` switch.
4. **Role dashboards exist but are all switched off** (`staff_home`, `crew_desk_home`, `production_home`, `planner_home`). Giving each workstation its own dashboard is a configuration change (turning those switches on), not new code. It needs approval.
5. **Platform Administration has no dashboard of its own beyond `/admin`.** `/admin` serves as its dashboard; nothing new is proposed.

## 3. This PR (UI only, switch `workstations`, off)
- `src/lib/workstation.ts`: pure rules mapping what the database already says to the hierarchy above. It grants nothing.
- **Sidebar:** heading for the current workstation (with the company name) and its subaccount links. For example, Production shows **Labor Department**, which opens Crew Schedule, for Labor department members and company admins. MAVS Admin and Account Executive move into their own **Platform Administration** group; "MAVS Admin" reads **Super Admin** for Super Admins.
- **Phone drawer:** workstation heading, plus a **Platform Administration** heading before the platform items.
- **With the switch off,** the menu, its queries and every page are exactly as today.
- **Access is unchanged:** every page and function keeps its own checks; the menu only hides or shows links.
- The company-AE subaccount entries are wired (`companyAeOrgs`) but stay empty until section 4 is approved and built.

## 4. Database and permission changes that need separate approval (not implemented)
**Company Account Executives (Production and Labor Providers).** Proposed migration, which needs the owner's decision on what a company AE can do (see the open question):
```sql
create table public.org_account_execs (
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  active boolean not null default true,
  granted_by uuid, granted_at timestamptz not null default now(),
  revoked_by uuid, revoked_at timestamptz,
  primary key (org_id, user_id));
-- RLS on, no direct table access; immutable audit rows in a companion org_ae_activity table (same pattern as ae_activity).
```
Functions:
- `org_ae_set(p_org, p_user, p_active)` (`SECURITY DEFINER`, `search_path=''`) is allowed when:
  - the caller is a **company admin** of `p_org`, and `p_org` is of kind `production` or `labor`, and `p_user` is already a **member of that org** (no outsiders); **or**
  - the caller is a **verified Super Admin** (`admin_require_super(true)`, audited), who may add or remove AE access for any eligible workstation.

  Removing sets `active=false`, `revoked_by` and `revoked_at`. It **never deletes** the person, their membership or any history.
- `is_org_ae(p_org)`: helper for page and function checks. It always requires an active row **and** a current membership in that org, so an AE who leaves the company loses AE access automatically.
- `org_ae_directory(p_org)`: the company admin's list. `ae_admin_company_directory()`: the Super Admin's list across companies.

**Scope rules:**
- A company AE sees only their company's data, through new functions that check `is_org_ae(p_org)`. They never get Super Admin, platform AE or other companies' access.
- **Platform AEs stay exactly as today** (`ae_staff`, internal staff only). They do not become company AEs and do not get admin rights.

**Open question for the owner, before building section 4:** what should a **company** AE be able to do? Options:
- (a) Manage the company's client accounts (planners and other companies they work with), with notes, follow-ups and onboarding status. This mirrors the platform AE tools, scoped to one company.
- (b) Also prepare quotes for those clients.
- (c) Read-only access to the company's shows and quotes for client follow-up.

## 5. Approvals needed (none done)
1. Merge this PR. Merging deploys, but with the `workstations` switch off nothing changes.
2. Turn on `workstations` in `MAVS_FEATURES` (Vercel production configuration).
3. Turn on the role dashboards: `staff_home`, `crew_desk_home`, `production_home`, `planner_home`, one by one.
4. Decide what a company AE can do (section 4 open question). Then approve building and isolated-testing the company-AE migration.
5. Apply that migration to production, after its own review and isolated test.
6. Turn on `account_executives` if it isn't already, for the platform AE workspace.

## Menu layout (agreed with the owner on Issue #12, 2026-12-28)
Behind the same `workstations` switch. Rules: `src/lib/workstation-menu.ts` (tests: `tests/unit/workstation-menu.test.mjs`).
- The sidebar follows Light/Dark (a light sidebar in Light, today's dark sidebar in Dark), with a line between it and the page.
- Notifications are at the top of the Dashboard (latest 5, More, delete) and no longer in any menu; Dashboard carries the unread badge
  (owner, 2026-12-31).
- The small calendar on each dashboard marks scheduled days with dots and links to the full calendar at `/calendar`
  (year, month, week, agenda, upcoming and past shows).
- Dashboard and Messages stay at the top, in that order, for every account (sidebar and phone menu).
- The outlined box holds each account's own shortcuts: its phone bar minus those two.
- The phone bottom bar for each account:

| Account | Bar |
|---|---|
| Freelancers | Bulletin, Tasks, Classes, Gigs, Jobs |
| Staff | Bulletin, Tasks, Classes, My Schedule, Messages (Check-in takes the Messages spot when built) |
| Labor Providers | Crew Schedule, Tasks, Coordinator, Staff, Find freelancers (Data takes that spot when built) |
| Production | Crew Schedule, Quote requests, Staff Roster, Data, Find freelancers (Companies and Labor Department take the last two spots when built) |
| Labor Department | Crew Schedule, Staff Roster, Find freelancers, Tasks, Messages |
| Event Planners | Shows, Find AV Services, Quote requests, Messages |
| Super Admin | Super Admin, Account Executive, Messages, Sign-ups, Support |
| Platform AE | Account Executive, Messages |

- A shortcut shows only when that page is already in the account's menu. If a Super Admin has set a custom bottom
  menu (Admin → Customization), that menu is kept on phones.
