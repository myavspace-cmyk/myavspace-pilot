# Financial privacy correction (security fix)

**Authorization:** owner decision 1, #12 comment 7722109781. In-house technicians don't see or change client financial records unless separately authorized. This is a separate security fix, reviewed before the six migrations.

**Status:** draft PR.
- **App gates are in this branch.** They are a security fix, not a feature, so there's no switch. They fail closed.
- **The database part is a draft only:** [`financial-privacy.draft.sql`](financial-privacy.draft.sql). **Not applied.**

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

## Rollback
- **Database:** restore the five policies and six RPCs from their migrations, then drop the new functions, table and column. This re-opens the gap, so only with owner approval.
- **App:** revert this branch.
