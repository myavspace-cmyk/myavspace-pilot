# Proposal: change orders (database part)

**Status:** for review. **Nothing is applied**, and there's no draft migration yet; the shapes are described below for review first.

## Already built (audit, 2026-12-15)
- **Request, price, approve:** `request_change` → `propose_change` (priced revisions, `rev_no`) → `respond_change`. Planner only; answers apply to the latest revision only; the row is locked.
- **Audit trail:** `log_activity` on every step.
- **Extra positions and gear:** extra positions come from changes (`add_change_position`); gear comes from approved changes (`trg_change_gear`).
- **Final billing:** the suggested final invoice includes approved changes, plus a `revised_total` summary.
- **Phone approvals:** #54 (disabled).
- **This PR (disabled, `change_reconciliation`):** a revision diff, and a crew-hours reconciliation for production (hours as requested, as booked after call changes, and as worked; call-change hours not covered by an approved change; worked hours beyond the booking).

## Needs schema
1. **Line categories:** each revision line gains `category`, validated in `propose_change`. Existing lines read as `other`. This lets billing total by category and reconcile labor lines against crew hours. Categories:

   | Category | Covers | Reconciles against |
   |---|---|---|
   | `labor` | additional positions | positions created by the change |
   | `hours` | extra hours on existing bookings | call-change hours (item 3) |
   | `overtime` | hours past the overtime threshold | worked hours past the threshold, per labor company rules |
   | `equipment` | owned gear | gear sections from the change |
   | `rentals` | sub-rented gear | rental requests and offers |
   | `transportation` | trucking, travel, parking | none (pass-through) |
   | `rooms` | additional rooms or spaces | rooms (#56 proposal) |
   | `production_services` | design, programming, show calling and so on | none |
   | `other` | anything else | none |
2. **Authorized client approval:** planner memberships gain `can_approve_changes boolean` and `approval_limit numeric null` (null means unlimited). `respond_change(approve)` checks both, inside the existing lock.
   - Over the limit, the answer becomes "needs a higher approver", with an in-app notice to approvers; there's no partial approval.
   - Admins of the planner company manage the flags through an RPC.
   - **Default:** every current planner member keeps approval with no limit, so nothing changes until a company sets limits.
3. **Extra hours as change orders:** `call_changes.change_id` (nullable).
   - When a call change adds hours on a position that isn't covered by an approved change, production can attach it to a new change request it prepares for the planner. The `hours` line is prefilled; the planner still approves or declines.
   - The reconciliation panel then shows those hours as "awaiting approval" instead of "not covered".

## Financial reconciliation design (four separate ledgers)
The same show has four kinds of money, with different owners and different viewers. They must never be merged into one view.

| Ledger | Between | Source of truth today | Approved by |
|---|---|---|---|
| **Client revenue** | Planner → production company | Quote and approved change orders; invoices (`invoices`) | Planner (quote and change approval) |
| **Production costs** | Production company (internal) | Gear, rentals, transport, internal labor costs (not modeled as costs yet) | Production company |
| **Labor company invoices** | Production company ← labor company | Labor invoices from approved worked hours × bill rates (`labor_bill_rates`, phase 4c) | Production company approves hours; labor company bills |
| **Technician compensation** | Labor company → technician | Crew invoices from approved worked hours × pay rate (`offer_pay`, `crew_invoices`, `billable_hours`) | The crew's company approves hours |

**Rules**
- **Approval chain:** client approval (quote and change orders) authorizes client billing. A company approving worked hours authorizes technician pay and labor-company billing. **Neither implies the other.** #61 shows them side by side but never lets one stand in for the other.
- **One source per line:** a client invoice line comes from exactly one approved quote line or approved change line, so an hour can't be billed twice to the client. Reconciliation compares ledgers; it never copies amounts between them.
- **Unapproved hours:** extra booked or worked hours beyond client-approved scope become a *proposed* change order (item 3), and are only billable to the client after approval.

**Privacy (who may see what)**
| Viewer | Client revenue | Production costs | Labor invoices | Technician pay |
|---|---|---|---|---|
| Planner | Yes (their show) | No | No | No |
| Production company | Yes | Yes | Yes (their labor companies) | No, except in-house crew, who are visible to labor coordinators only |
| Labor company | No | No | Yes (their own) | Yes (their own crew) |
| Technician | No | No | No | Their own pay only |

These match today's row-level security (quotes and invoices; `labor_bill_rates` members only; `offer_pay` for the freelancer, the sending labor company and labor coordinators). New ledgers follow the same pattern.

## Permissions and verification
- Same audiences as `change_requests` and `change_revisions` today. Writes go only through RPCs.
- Isolated rebuild (#49) with RLS tests.
- Concurrency tests: two approvers racing, and an approver whose limit changes during approval.

## Approved decisions (owner, #12 7722109781): what changes here
- **Financial integrity is migration 3** in the approved order: `finance-integrity.draft.sql` (#46).
  - Client invoices: a cap of quote + latest approved change revisions under a per-show lock; one live final per show; deposits and installments count toward the cap.
  - **Credit notes:** negative, against one sent or paid invoice of the same show, never more than it.
  - **Corrections:** a sent invoice is voided and reissued; a paid one gets a credit note.
  - **Labor invoices:** one live invoice per shift (the double-billing race reproduced and fixed).
  - Append-only adjustment history.
  - Verified locally in 20 scenarios; isolated tests in `finance-integrity.e2e.mjs` (#49).
- **Financial privacy (migration 0, draft PR #62):** in-house techs get no client financials unless authorized.
  - This PR's ledgers already exclude them: production costs need `is_labor_coordinator`, and crew pay needs a labor-company admin.
  - With #62 the money page returns 404 for techs, so the hours panel isn't reachable either.
  - **Merge note:** #61 and #62 both edit `money/page.tsx`. Whichever merges second needs a small rebase (keep #62's access check, then #61's panels).
