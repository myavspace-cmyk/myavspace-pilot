# Financial privacy correction (security fix)

**Authorization:** owner decision 1, #12 comment 7722109781. In-house technicians don't see or change client financial records unless separately authorized. This is a separate security fix, reviewed before the six migrations.

**Status:** draft PR.
- **App gates are in this branch.** They are a security fix, not a feature, so there's no switch. They fail closed.
- **The database part is now executable SQL:** [`financial-privacy.migration-draft.sql`](financial-privacy.migration-draft.sql). It contains the real function definitions, policies, grants and revokes, generated from the current function bodies with only the access checks changed. **Not applied** to the pilot or production. It lives outside `supabase/migrations`.

## The gap (found 2026-12-15)
An in-house tech is a member of the production company, so `event_role()` returns `production`. Today they can:

| | What |
|---|---|
| **Read** | quotes (including drafts), quote revisions, change-order prices, client invoices, show totals (`event_money`), quote requests with prices |
| **Write** | create and send quotes and client invoices (`save_quote`, `save_invoice`), mark invoices paid or void (`set_invoice_status`), price change orders (`propose_change`, `add_change_position`), answer quote requests with a price (`respond_quote_request`) |
| **Pages** | the money page (direct URL), the show page's quote box, totals and change pricing, the billing page's client invoices, quote requests |

"In-house tech" means `is_inhouse_tech(org)`: staff on the company's roster who aren't admins or in the labor department. Admins, office staff, warehouse staff and labor coordinators are unaffected.

## The fix
**Database (the authority):**
- `sees_client_finance(event)` and `writes_client_finance(event)`;
- the RLS policies for quotes, quote revisions, invoices, change revisions and quote requests;
- six RPC checks;
- notifications skip techs;
- `memberships.finance_access`, granted by an admin with a reason through `set_finance_access`, read-only, logged in `finance_access_log`.

**App (defense in depth, this branch):** `src/lib/finance-access.ts`.

| Page or action | Change |
|---|---|
| Money page | 404 without read access (direct URLs included); forms only with write access |
| Show page | Quote box, totals and change orders only with read access; the quotes query isn't even made otherwise. Authorized techs see change orders without forms or internal notes. |
| Billing | Drops client invoices only from shows run by the company where the person is a tech. Dual-role people keep their other roles' invoices. |
| Quote requests | Page restricted; the answer action is refused on the server |
| Server actions (`saveQuote`, `saveInvoice`, `invoiceStatus`, `proposeChange`, `addChangePosition`) | Refused on the server |

Until the database part exists, an in-house tech has **no** client-finance access in the app (the `sees_client_finance` lookup falls back to "no").

## Verification
- **Throwaway local Postgres 16** (stand-ins for today's helpers and policies, run as the `authenticated` role, never the project database). Rows visible on one show:

  | Account | Before (quotes / invoices / quote rev / change rev / quote requests) | After |
  |---|---|---|
  | Admin | 2 / 2 / 1 / 1 / 1 | unchanged |
  | In-house tech | 2 / 2 / 1 / 1 / 1 (drafts included) | 0 / 0 / 0 / 0 / 0 |
  | Authorized tech | — | 2 / 2 / 1 / 1 / 0, read only (`writes_client_finance` = false) |
  | Planner | 1 / 1 / 1 / 1 / 0 (no drafts) | unchanged |
  | Other company admin | 0 | 0 |
  | Tech at A who is admin at B | sees A | sees none of A; still sees B's own show |
  | Tech at A who is a member of the show's planner company | — | planner view (no drafts, no quote requests) |
  | Labor-department staff on the roster | full | unchanged (coordinator) |

  Granting: a tech can't grant themselves; an admin must give a reason; every change is logged.
- **Unit:** `tests/unit/finance-access.test.mjs` covers the access rules (including fail-closed) and that every page and action is wired.
- **Isolated (#49):**
  - `financial-privacy.e2e.mjs`: RLS, RPCs, authorization, dual-role and direct URLs in a real browser;
  - `cross-company.e2e.mjs`: switches to the corrected matrix (`FIN_FIX=1`).

## Recovery (forward-fix only)
Restoring the old permissions would re-open the disclosure, so it is **not** a recovery step.
- **Database:** the SQL is one transaction behind a preflight, so a failure part-way leaves nothing applied. After it commits, problems are fixed forward in a new reviewed transaction (correct a grant with `set_finance_access`, or replace one function keeping its access check).
- **App:** reverting the app alone is safe; the database stays protective.

## Full-schema verification (2026-12-15)
**Two kinds of test, kept separate:**
- **Stub tables** (earlier rounds): small stand-ins for the helpers and policies. Useful for the logic, but not proof against the real app.
- **Full application schema** (this round): a throwaway local Postgres 16 with **all 68 repository migrations applied in order**, plus a minimal Supabase stand-in (auth, storage and cron schemas; Supabase's default grants of **all** table privileges to `anon` and `authenticated`, so RLS is the only guard, as in production). Users act through JWT claims as the `authenticated` role, which is exactly what a direct API call does. Harness: `tests/fullschema/` in #49.
  - **Fidelity:** compared with the pilot's schema fingerprint, the following **match exactly**: 136 tables' columns, 87 policies, 135 RLS flags, 321 indexes, 620 constraints, 88 triggers and the grants on all 476 functions.
  - Table grants differ only by the Postgres 17 `MAINTAIN` privilege (the pilot runs 17; this is local 16).
  - One function differs: the repo's `admin_overview()` declares an unused variable that the pilot's doesn't. Cosmetic drift, noted for #51/#55.

**Data:** fictional companies and 10 accounts, created through the real invite-gated sign-up, with quotes, a draft, an approval, a deposit invoice, a priced change and a quote request, all through the real RPCs.

### Reads, as each account (show 1). `money` = `event_money()`; `tasks` = client-finance dashboard tasks; `notif` = quote notices
**Today:**
```
account                quotes inv    qrev  crev  qreq  activity money  tasks  notif 
prod admin             2      3      1     3     1     9        1000.00 1      3     
house tech             2      3      1     3     1     9        1000.00 1      3     
house tech 2           2      3      1     3     1     9        1000.00 1      3     
planner                1      2      1     3     1     9        1000.00 0      1     
rival admin            0      0      0     0     0     0        refused 0      0     
tech+rival admin       2      3      1     3     1     9        1000.00 1      3     
tech+planner           1      2      1     3     1     9        1000.00 1      4     
labor dept staff       2      3      1     3     1     9        1000.00 1      3     
labor provider         0      0      0     0     0     9        refused 0      0     
freelancer             0      0      0     0     0     9        refused 0      0
```
**After migration 0:**
```
account                quotes inv    qrev  crev  qreq  activity money  tasks  notif 
prod admin             2      1      1     1     1     6        1000.00 2      3     
house tech             0      0      0     0     0     0        refused 0      2     
house tech 2           0      0      0     0     0     0        refused 0      2     
planner                1      1      1     1     1     6        1000.00 0      0     
rival admin            0      0      0     0     0     0        refused 0      0     
tech+rival admin       0      0      0     0     0     0        refused 0      2     
tech+planner           1      1      1     1     1     6        1000.00 0      2     
labor dept staff       2      1      1     1     1     6        1000.00 2      3     
labor provider         0      0      0     0     0     0        refused 0      0     
freelancer             0      0      0     0     0     0        refused 0      0
```
- The "tech + planner" account keeps the planner's view: it's a member of the show's planner company.
- The 3 dashboard tasks it keeps come from that role too.

### Writes, self-granting, grants, notifications and activity (today vs after)
```
=================== base_app
--- office staff keep working (run first)
labor-dept staff sends a quote (show 3):  ALLOWED
planner asks for changes (notifies production): ALLOWED
   notified -> admin: 1, labor-dept: 1, tech: 1, emails queued for tech: 4
admin marks deposit paid:                 ALLOWED
--- tech on a show with no approved quote (no business rule in the way)
tech save_quote (show 3):  ALLOWED
--- activity log entries about quotes/invoices/change pricing on show 1
booked freelancer: 6, labor provider: 6, tech: 6, planner: 6
   ...staffing activity still visible to them: freelancer 7, provider 7
--- grants table
tech inserts own grant row:   REFUSED: relation "public.finance_access_grants" does not exist
--- tech, direct RPC calls (bypassing the app)
save_quote:            REFUSED: This show already has an approved quote. Use a change request.
save_invoice (send):   ALLOWED
set_invoice_status:    REFUSED: Only sent invoices can be marked paid
propose_change:        ALLOWED
add_change_position:   REFUSED: The planner has not approved this change
respond_quote_request: ALLOWED
--- tech, direct table writes
insert quotes:         REFUSED: permission denied for table quotes
update invoices:       REFUSED: permission denied for table invoices
--- self-granting finance access
set_finance_access(self):          REFUSED: function public.set_finance_access(unknown, unknown, boolean, unknown) does not exist
update own memberships row (role):  REFUSED: permission denied for table memberships
read grants table as tech:          ERROR relation "public.finance_access_grants" does not exist
insert finance_access_log:          REFUSED: relation "public.finance_access_log" does not exist
labor-dept staff grants tech:       REFUSED: function public.set_finance_access(unknown, unknown, boolean, unknown) does not exist
rival-company admin (dual) grants:  REFUSED: function public.set_finance_access(unknown, unknown, boolean, unknown) does not exist
admin grants without reason:        REFUSED: function public.set_finance_access(unknown, unknown, boolean, unknown) does not exist
admin grants own access:            REFUSED: function public.set_finance_access(unknown, unknown, boolean, unknown) does not exist
--- authorized tech (admin grants tech 2 with a reason)
grant:                 REFUSED: function public.set_finance_access(unknown, unknown, boolean, unknown) does not exist
reads quotes:          2 (drafts incl.), event_money: 1000.00
save_invoice:          ALLOWED
set_invoice_status:    REFUSED: Only sent invoices can be marked paid
propose_change:        ALLOWED
quote requests:        1 (company-wide lists stay office-only)
revoke:                REFUSED: function public.set_finance_access(unknown, unknown, boolean, unknown) does not exist
after revoke reads:    2
log (admin view):      ERROR relation "public.finance_access_log" does not exist
log (tech view):       ERROR relation "public.finance_access_log" does not exist
colleague reads grants: ERROR relation "public.finance_access_grants" does not exist (after revoke: none to see anyway)
=================== full_app
--- office staff keep working (run first)
labor-dept staff sends a quote (show 3):  ALLOWED
planner asks for changes (notifies production): ALLOWED
   notified -> admin: 1, labor-dept: 1, tech: 0, emails queued for tech: 3
admin marks deposit paid:                 ALLOWED
--- tech on a show with no approved quote (no business rule in the way)
tech save_quote (show 3):  REFUSED: Only the production company's office staff can write quotes
--- activity log entries about quotes/invoices/change pricing on show 1
booked freelancer: 0, labor provider: 0, tech: 0, planner: 6
   ...staffing activity still visible to them: freelancer 1, provider 1
--- grants table
tech inserts own grant row:   REFUSED: permission denied for table finance_access_grants
--- tech, direct RPC calls (bypassing the app)
save_quote:            REFUSED: Only the production company's office staff can write quotes
save_invoice (send):   REFUSED: Only the production company's office staff can write invoices
set_invoice_status:    REFUSED: Only the production company's office staff can update invoices
propose_change:        REFUSED: Only the production company's office staff can prepare a change
add_change_position:   REFUSED: Only the production company's office staff can add positions
respond_quote_request: REFUSED: Only the company asked can answer this request
--- tech, direct table writes
insert quotes:         REFUSED: permission denied for table quotes
update invoices:       REFUSED: permission denied for table invoices
--- self-granting finance access
set_finance_access(self):          REFUSED: Only a company admin can change this
update own memberships row (role):  REFUSED: permission denied for table memberships
read grants table as tech:          0
insert finance_access_log:          REFUSED: permission denied for table finance_access_log
labor-dept staff grants tech:       REFUSED: Only a company admin can change this
rival-company admin (dual) grants:  REFUSED: Only a company admin can change this
admin grants without reason:        REFUSED: Give a reason for this change
admin grants own access:            REFUSED: You can't change your own access
--- authorized tech (admin grants tech 2 with a reason)
grant:                 ALLOWED
reads quotes:          2 (drafts incl.), event_money: 1000.00
save_invoice:          REFUSED: Only the production company's office staff can write invoices
set_invoice_status:    REFUSED: Only the production company's office staff can update invoices
propose_change:        REFUSED: Only the production company's office staff can prepare a change
quote requests:        0 (company-wide lists stay office-only)
revoke:                ALLOWED
after revoke reads:    0
log (admin view):      grant:Prepares bids | revoke:No longer bidding
log (tech view):       0
colleague reads grants: 0 (after revoke: none to see anyway)
```

**Reading the results:**
- **Today, a tech can bypass the app by calling the database directly** to send a quote to the client, send a client invoice, price a change order and answer a quote request. Booked freelancers and the outside labor company can read 6 finance entries in the activity log.
- After the fix, all of these are refused or hidden, while staffing activity stays visible.
- Office staff (admin, labor department) keep working, and the access check now runs before any business rule.

**Self-granting is closed at every path:**
- calling `set_finance_access` for oneself;
- a colleague in the labor department, or an admin of another company, granting it;
- an admin granting their own access;
- writing the grants or log tables directly;
- editing one's own membership row.

**Authorized tech (granted by an admin with a reason):** reads this show's client financials, but every write is refused and company-wide quote requests stay office-only. Revoking removes the access immediately. Both changes are logged, and only admins see the log.

### Disclosure audit
| Path | Today | After |
|---|---|---|
| Tables (quotes incl. drafts, revisions, change prices, invoices, quote requests) | Techs read all | RLS: no (unless authorized, read-only) |
| `event_money()` totals | Techs read | Refused |
| Activity log (quote, invoice and change-pricing entries) | **Everyone on the show, including labor companies and crew** | Only people who see client financials. Old rows are hidden by the same policy. |
| Dashboard tasks (revise quote, price change, answer quote request) | Techs got them | Not for techs |
| Notifications and emails (`quote_*`, `qr_*`) | Techs notified (titles, no amounts); emails are generated from notifications | Skipped for techs at the source (`notify_org`) |
| Show recap totals | Already refused for techs (`show_recap` needs warehouse access or a labor company) | Unchanged |
| Admin reports and revenue | Platform admins only (`admin_require`) | Unchanged |
| Exports | No finance export outside admin | — |
| Historical notifications and emails already sent to techs | — | **Pilot: 0 in-house techs today, so 0 such records** (read-only lookup). Nothing to clean up. |

## Historical exposure review (pilot, read-only, 2026-12-14)
"No in-house technicians" does not settle it, because the activity log was readable by everyone on a show.
| Path | Who could read it | Pilot records | Finding |
|---|---|---|---|
| Activity log finance entries | Everyone on the show, incl. booked crew and labor companies (RLS), and the show page's activity panel renders for every role since `d2eb70c` (Dec 6) | 13 entries, Dec 1-5: quote_sent 4, quote_approved 5, invoice_sent 2, invoice_paid 1, change_proposed 1. Titles carry no amounts. | **Possible disclosure of the fact and timing of quotes/invoices** to 1 labor-company account and 2 crew accounts (all test accounts on `example.com`; last sign-ins Dec 2, 6, 13). Whether they opened it can't be established: there are no page-view logs. Amounts were never in these rows. |
| Notifications (`quote_*`, `qr_*`, `invoice_*`, `change_*`) | Recipients only | 16 rows, all to office or planner members | No disclosure |
| Email outbox (finance types) | Recipients only | 0 rows | No disclosure |
| Quotes, invoices, revisions, quote requests | Techs (RLS) | 0 in-house techs | No disclosure |
| `event_money()` totals, dashboard tasks | Techs | 0 in-house techs | No disclosure |
After release, the same RLS change hides the 13 old entries from everyone without client-finance access. No data is deleted. Recommendation: since all three accounts are test accounts, no notice is needed; if the owner treats them as real, the notice would say quote/invoice status entries (no amounts) were visible on shows they worked.

## Crew compensation and private roster notes (migration 0b, owner approval 7723731707)
**File:** `crew-compensation-privacy.migration-draft.sql`. It is one transaction, released in the same window as migration 0, after it. Like migration 0, it has a built-in preflight and is forward-fix only.

| Data | Who sees it after | Before |
|---|---|---|
| Crew default rates (`labor_roster`) | Admins and labor coordinators; **separately authorized payroll staff**; each technician sees **their own** (`my_roster_terms()`, and their own row in `labor_crew()`) | Every company member, directly and through `labor_crew()` |
| Private roster notes | Admins and labor coordinators only. **A payroll grant does not open notes.** | Every company member, through `labor_crew()` |
| Booking pay (`offer_pay`) | The technician; the company that booked them: coordinators **or payroll** (both kinds of company) | In-house: coordinators; labor companies: every member |
| Crew invoices | The sender; coordinators; payroll (**read only**: only coordinators record payment) | Sender and coordinators |
| Labor bill rates | Coordinators | Every member |

**One rule for both kinds of company** (owner: consistent compensation privacy across production and labor companies). Crew pay and notes follow `is_labor_coordinator`: a company admin, or a member of its labor department.
- **Labor companies get the labor-department setting** (a Team page control, "Crew coordinator" or "No crew pay or notes"; warehouse stays production-only).
- **Nobody loses access at release:** existing non-admin labor-company members are moved into the labor department (pilot: 0 such members), and new members join in it.
- **Admins can opt someone out:** taking a person out of the department removes crew pay and notes.
- **Also following the coordinator rule in labor companies:**
  - recording crew-invoice payment;
  - crew-invoice notices (which carry the amount);
  - labor bill rates.
- **Crew booking permissions are unchanged.** A labor-company member outside the department can still book crew, but doesn't see pay.
- **Stage 3's pay-change history** now uses the same rule (it was admin-only).

**Payroll authorization:**
- It has its own table and log, separate from roster notes and from client-finance access.
- Only an admin can grant it, a reason is required, and it is never self-granted.
- It can only go to a current member, and revoking it takes effect immediately.
- If the person leaves the company, it stops counting even if the grant row is left behind.
- Admins see the log.

### Full-schema results (fictional seed; each account through direct API calls and the real functions)
Columns:
- `direct` = select rates from the table;
- `crew_X` = `labor_crew(X)` rates and notes returned;
- `pay` = booking-pay rows;
- `inv` = crew invoices;
- `own_rate` = `my_roster_terms()`.

Company D has an in-house roster of 5 with private notes, two in-house bookings (techs 02 and 03) and two crew invoices.

**Before:**
```
account                    direct  crew_D  crew_E  crew_B  pay  inv  own_rate    
D admin                    5       5r/5n   -       -       2    2    n/a         
D tech                     5       5r/5n   -       -       1    1    n/a         
D tech (own in-house offer) 5       5r/5n   -       -       1    1    n/a         
D tech + E admin           6       5r/5n   1r/1n   -       0    0    n/a         
D labor coordinator        5       5r/5n   -       -       2    2    n/a         
planner                    0       -       -       -       0    0    n/a         
E admin                    1       -       1r/1n   -       0    0    n/a         
B labor-co admin           1       -       -       1r/1n   1    1    n/a         
B labor staff (no dept yet) 1       -       -       1r/1n   1    1    n/a         
freelancer (B, E roster)   2       -       -       -       1    1    n/a
```
**After (with payroll grant, revocation, leaving and labor-company tests):**
```
account                    direct  crew_D  crew_E  crew_B  pay  inv  own_rate    
D admin                    denied  5r/5n   -       -       2    2    none        
D tech                     denied  1r/0n   -       -       1    1    42.00       
D tech (own in-house offer) denied  1r/0n   -       -       1    1    43.00       
D tech + E admin           denied  1r/0n   1r/1n   -       0    0    46.00       
D labor coordinator        denied  5r/5n   -       -       2    2    48.00       
planner                    denied  -       -       -       0    0    none        
E admin                    denied  -       1r/1n   -       0    0    none        
B labor-co admin           denied  -       -       1r/1n   1    1    none        
B labor staff (no dept yet) denied  -       -       1r/1n   1    1    none        
freelancer (B, E roster)   denied  -       -       -       1    1    70.00,50.00 

== payroll authorization
tech grants self:        ERROR Only a company admin can change payroll access
non-admin grants other:  ERROR Only a company admin can change payroll access
admin, no reason:        ERROR Give a reason
admin grants outsider:   ERROR That person isn't on your team
direct insert grant:     ERROR permission denied for table payroll_access_grants
direct insert log:       ERROR permission denied for table payroll_access_log
self-promote to labor:   ERROR permission denied for table memberships
rival admin grants in D: ERROR Only a company admin can change payroll access
admin grants D tech 03:   ok
E admin grants 06 in E:  (06 is already E admin)
account                    direct  crew_D  crew_E  crew_B  pay  inv  own_rate    
03 with D payroll          denied  5r/0n   -       -       2    2    43.00       
02 (no grant)              denied  1r/0n   -       -       1    1    42.00       
03 sees grants/log:      1/0   admin: 1/1   tech 02: 0/0
03 marks invoice paid:   ERROR Only the labor company can record payment
03 grants 02 onward:     ERROR Only a company admin can change payroll access
admin revokes 03:         ok
account                    direct  crew_D  crew_E  crew_B  pay  inv  own_rate    
03 after revoke            denied  1r/0n   -       -       1    1    43.00       
account                    direct  crew_D  crew_E  crew_B  pay  inv  own_rate    
03 granted, left company   denied  -       -       -       1    1    43.00       
log entries:             true:Runs weekly payroll | false:Role ended | true:Back on payroll

== labor company B: the same rule as production
account                    direct  crew_D  crew_E  crew_B  pay  inv  own_rate    
B admin                    denied  -       -       1r/1n   1    1    none        
B staff (pre-existing)     denied  -       -       1r/1n   1    1    none        
11 department after 0b:   labor
12 joins B after 0b, dept: labor
B admin sets warehouse:   ERROR That department isn't available for this company
B admin removes 11 from labor:  ok
account                    direct  crew_D  crew_E  crew_B  pay  inv  own_rate    
B staff, no department     denied  -       -       0r/0n   0    0    none        
11 marks invoice paid:    ERROR Only the labor company can record payment
11 still books crew:      staffing visible 1, labor_crew rows 1
B admin grants 11 payroll:  ok
account                    direct  crew_D  crew_E  crew_B  pay  inv  own_rate    
B staff + payroll grant    denied  -       -       1r/0n   1    1    none        
B admin restores 11 labor:  ok
account                    direct  crew_D  crew_E  crew_B  pay  inv  own_rate    
B staff back in labor      denied  -       -       1r/1n   1    1    none
```
**Results:**
- Dual role: 06, a D tech and E admin, sees all of E but only their own pay in D.
- Cross-company: 03's payroll grant in D gives nothing in E or B.
- Migration 0's read matrix is unchanged with 0b applied.
- Preflight tests:
  - re-run, changed function, changed policy and changed column grant all stop the transaction with nothing created.
- Stages 1–6: applied on top and re-tested, with identical results.
- App: all 431 calls still resolve.

### Concurrency (`payconcurrency.sh`)
```
two coordinators pay one crew invoice:
  second: Only open invoices can be marked paid
  first: ok
  paid notices to the crew member: 1
two admins grant the same payroll access:
  first: ok
  second: ok
  grant rows: 1, log rows: 2
two admins revoke it:
  second: This person has no payroll access to remove
  first: ok
  grant rows: 0, log rows: 3
revocation reaches an open session at its next statement:
  crew invoices before: 2
  after revoke, same transaction: 1
```
There is no double payment and no duplicate grant. Every completed change is logged, and a concurrent revoke of a grant that is already gone is refused. A revocation is seen at the session's very next statement; nothing is cached.

### Disclosure audit (pilot, read-only, 2026-12-15)
| Path | Pilot records | Finding |
|---|---|---|
| Roster rates and notes | 2 rates and 1 note. No non-coordinator member in any company whose roster has rates. | No colleague could have read them |
| Notifications with amounts | 1 crew-invoice and 2 labor-invoice notices, all to admins or coordinators. The 4 offer notices to crew carry no amounts. | No disclosure |
| Activity log | 10 offer entries (sent/confirmed): position only, no pay | No disclosure |
| Emails | 3 account invites only | No disclosure |
| Exports | Platform-admin only (`admin_require`); `admin_revenue` gives company-wide totals only | No change needed |
| Profile day/hourly rates | Published by the technician on their own profile | Intentionally public; unchanged |

### Follow-up (not built; ships disabled when built)
Admin screens to grant or revoke finance access and payroll access. Until then, grants are made only by an admin, through the database function.

## Coordinated release plan
1. **Review:** independent review of this PR and the SQL. Reviewers can reproduce the full-schema run with `tests/fullschema/`.
2. **Preflight (built into the SQL, runs first in the same transaction):** the SQL aborts with nothing applied if any of the following holds:
   - any of the 9 functions differs from what the draft was generated against (md5 of `pg_get_functiondef`);
   - any of the 6 policies differs;
   - the fix is already present.

   Expected hashes were read from production on 2026-12-14 and match the local full schema exactly.
   **Tested:** a clean apply passes; a re-run aborts; a changed function aborts with nothing created; a changed policy aborts.
   **Also before the window:** confirm a point-in-time restore point exists, and count in-house techs.
3. **App first (this PR).** It is safe on today's database: it fails closed, and in-house techs get no client financials, since the new database helper doesn't exist yet.
4. **Database second,** in the same window: `psql -v ON_ERROR_STOP=1 -f financial-privacy.migration-draft.sql`.
5. **Post-release checks** (as each role through the real app, plus read-only SQL):
   - a tech gets a 404 on `/events/<id>/money` and no prices on the show page;
   - `select count(*) from quotes` as a tech returns 0;
   - crew and labor accounts see no finance activity entries;
   - the admin and the labor-department coordinator are unchanged;
   - quote notices skip techs.
6. **If something goes wrong:** forward-fix only (see Recovery). Never restore the old permissions.
7. **Migration 0b** (crew pay and notes) runs right after migration 0, in the same window, with its own preflight. No app change is needed.
8. **#63 stays unmerged** as integration evidence. #61 is rebased onto #62 after #62 ships.

## Integrating with #61
#61 changes the same money page (reconciliation panels). Integration branch `claude/integrate-61-62` merges both with #62's access check kept first and #61's panels after it. The panels already exclude techs (costs need a labor coordinator; crew pay needs a labor-company admin).
