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
1. **Line categories:** each revision line gains `category` (`labor`, `equipment`, `hours`, `services`, `other`), validated in `propose_change`. Existing lines read as `other`. This lets billing total by category and reconcile labor lines against crew hours.
2. **Authorized client approval:** planner memberships gain `can_approve_changes boolean` and `approval_limit numeric null` (null means unlimited). `respond_change(approve)` checks both, inside the existing lock.
   - Over the limit, the answer becomes "needs a higher approver", with an in-app notice to approvers; there's no partial approval.
   - Admins of the planner company manage the flags through an RPC.
   - **Default:** every current planner member keeps approval with no limit, so nothing changes until a company sets limits.
3. **Extra hours as change orders:** `call_changes.change_id` (nullable).
   - When a call change adds hours on a position that isn't covered by an approved change, production can attach it to a new change request it prepares for the planner. The `hours` line is prefilled; the planner still approves or declines.
   - The reconciliation panel then shows those hours as "awaiting approval" instead of "not covered".

## Permissions and verification
- Same audiences as `change_requests` and `change_revisions` today. Writes go only through RPCs.
- Isolated rebuild (#49) with RLS tests.
- Concurrency tests: two approvers racing, and an approver whose limit changes during approval.
