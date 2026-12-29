# Job costing, phase 1 (profit per show)

Switch: `job_costing` (in `MAVS_FEATURES`). Off by default. Migration: `supabase/migrations/20261230010000_job_costing.sql`.
Plan and owner decisions: Issue #12.

## Owner decisions built in
1. Overtime rule: each company decides (admins set it under Data → settings). Default until set: after 10 h at 1.5×.
2. Approvers: each company decides (admins only, or admins plus listed members).
3. Add-on prices: the office sets the price when approving.
4. Offline: crew actions queue on the phone and send later; each carries a unique key and its tap time.

## How profit is worked out
- Revenue = approved quote revision subtotal + approved/billed add-ons (qty × office price).
- Cost so far = approved in-house crew hours × company pay rates (with the overtime rule)
  + outside labor invoices (not void) + sub-rentals (not cancelled) + "actual" cost lines.
- Crew invoices are not added (they are the same hours; adding both would double-count).
- A position with no pay rate is flagged, never counted as $0.

## Screens (switch on)
- `/data`: all shows from the last 6 months and ahead — revenue, cost, profit, margin band, what needs attention.
- `/data/[event]`: one show — add-ons to price and bill, crew hours with overtime, outside labor, sub-rentals, other costs, change history.
- `/data/settings`: overtime rule, approvers, pay rates.
- Show page (`/events/[id]`): "Log an add-on" for confirmed crew and the production team; queued check-in/out for the show lead.

## Safety
- New tables: RLS on, no direct access; everything through `SECURITY DEFINER` functions with `search_path = ''`.
- Costs, rates and margins only through `job_is_approver`; planners (clients) and crew never see them.
- Every change goes to `job_cost_audit` (cannot be changed or deleted).
- Add-on photos: private bucket `job-addons`, path `<event>/<user>/<key>.jpg`, readable by the uploader and approvers.
- Queued check-ins are accepted only within 24 h of the tap; older ones go through the existing attendance correction.
- Billing adds lines to a draft invoice only; nothing is sent.

## Tests
- `tests/unit/job-costing.test.mjs` (pay math, queue rules, static checks).
- `tests/db/job-costing/run.sh` — 58 behaviour checks on a throwaway local PostgreSQL.

## Release (each step needs owner approval)
1. Apply the migration to production (guarded method, as for earlier migrations).
2. Add `job_costing` to `MAVS_FEATURES` and redeploy.
Rollback: remove the key from `MAVS_FEATURES` (screens disappear; data is kept).
