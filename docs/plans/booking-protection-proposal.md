# Proposal: booking protection (database part)

**Status:** proposal for review. **Nothing is applied.** The draft SQL is in [`booking-protection.draft.sql`](booking-protection.draft.sql), outside `supabase/migrations`, so no tool can pick it up. It needs independent database security and concurrency review, plus owner approval.

## What already exists (audit, 2026-12-15)
| Need | Today |
|---|---|
| Conflict detection | `staffing_matches` flags a crew member already offered or booked **on the same date**, shown only to the labor company in crew suggestions. No check at `send_offer` or `respond_offer`. Date-level, not time-level. |
| Replacement | When crew can't make a changed call, the offer becomes `unavailable` and the position reopens. The next `send_offer` links the new offer to the old one (`replaces`), and the page shows "needs replacement". |
| Availability | `profile_availability` (per date: available / limited / unavailable). Crew suggestions don't use it. |
| Rate transparency | `offer_pay` (rate and unit). Freelancer display, estimates and caveats are in PR #52. |
| Offer vs booking | Offer statuses are `sent`, `confirmed`, `declined` and `unavailable`. There's no "availability check" or "hold" stage, and no expiry. |

**Built without database changes (PR, disabled, `booking_protection`):** freelancer-side, time-level clash warnings before answering an offer (booked calls, other open offers, tight turnarounds under 60 minutes, unavailable or limited dates, overnight calls), "not booked until you confirm", and the offer's age.

## Proposed schema
1. **Offer expiry:** `offers.expires_at timestamptz null`, set by `send_offer` (an optional `p_expires_in` with a default from company settings). `respond_offer` refuses an expired offer ("This offer expired; ask the company to resend"). A scheduled job (or lazy evaluation in reads) marks expired offers `expired` and reopens the position. The freelancer sees the deadline; the labor company sees expired offers as reopen prompts.
2. **Availability checks (holds), distinct from offers:** a new kind `availability_check` (in `offers.kind`, default `offer`). It isn't a booking and doesn't fill positions. The freelancer answers "available / not available", and the company can then send a real offer in one step. That keeps "are you free?" separate from "you're booked".
3. **Server-side conflict check at booking:**
   - `respond_offer(accept)` refuses a time-level overlap with the freelancer's own confirmed calls (same overlap rule as the app, including overnight) unless `p_override_conflict` is passed with a reason. The reason is logged and visible to the company.
   - `send_offer` returns a warning row instead of silently allowing it.
   - Time overlap replaces the date-only check in `staffing_matches`.
4. **Backup crew (standby):** `staffing_standby (request_id, freelancer_id, rank, created_by, created_at)`. The company lists ranked backups for a position. When a booking becomes `unavailable` or is cancelled, the next backup gets a replacement offer prepared, which the coordinator sends with one tap. Backups see only that they're on standby, never other people's ranks.
5. **Cancellation protection:** `cancellation_terms` per labor company (hours-before thresholds and the pay due, for example "inside 48 h: 50% of scheduled hours; inside 24 h: 100%"). A snapshot is copied onto each offer at send time (`offers.cancellation_terms jsonb`) so the terms the freelancer accepted can't change afterward. A `cancel_booking(p_offer, p_reason)` RPC records who cancelled, when and why, and computes the protected amount from the snapshot. Hours-based billing (`billable_hours`) includes it as a line. **Payments stay off:** this records amounts only, in line with the payments rule.

## Permissions
- Same audiences as offers today. Freelancers see their own offers, expiry, terms and standby status. Labor companies see what they sent. Production sees its shows (`manages_offer`).
- All writes go through `security definer` RPCs with role checks, `for update` locks on the offer row, and an audit trail via `log_activity`.

## Verification before approval
- Isolated rebuild (#49) with RLS tests per role.
- Concurrency tests: two accepts racing (exactly one wins); expiry racing accept; cancel racing accept.
- Schema parity fingerprint updated.

## Open questions for the owner
1. Default offer expiry (24 h? 48 h?), and should companies set their own?
2. May freelancers override a time conflict with a reason, or should it be a hard block?
3. Cancellation terms: platform defaults, or set by each labor company only?
