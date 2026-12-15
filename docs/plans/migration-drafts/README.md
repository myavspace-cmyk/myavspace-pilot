# Executable migration drafts: stages 1–6 (migration 0 is in PR #62)

**Not migrations.** These files live outside `supabase/migrations`, so no tool applies them. **Nothing here has been applied** to the pilot or production. Every file was applied, in order and **each as one transaction**, to a throwaway local Postgres holding the **complete application schema** (all 68 repository migrations) and was tested there through the real functions, as each role.

## Two kinds of verification, kept apart
| | Stub tables (earlier rounds) | Full application schema (this round) |
|---|---|---|
| What | Small stand-in tables and helpers written for one check | All 68 repo migrations applied in order, with a minimal Supabase stand-in (roles, `auth`, `storage`, `cron`; **Supabase's default grants**, so RLS is the only guard) |
| Fidelity | Logic only | Matches the pilot's fingerprint for columns, policies, RLS, indexes, constraints, triggers and function grants. Differences: Postgres 16 vs 17 `MAINTAIN`; `admin_overview()` cosmetic drift |
| Users | Ad-hoc `auth.uid()` | Real invite-gated sign-up; JWT claims as `authenticated` (exactly a direct API call) |
| Proves | A rule is written correctly | The rule works with the real tables, policies, triggers and existing functions, and old app calls still work |
| Does **not** prove | Anything about the app | GoTrue sign-in, PostgREST, Storage, the browser: that's the #49 pipeline |

Harness: `tests/fullschema/` in #49. `mkchain.sh <db> <N>` builds the seeded schema, applies migration 0 and stages 1..N, and the `stageNtests.sh` scripts run the checks.

## Stages, dependencies, preflight and rollback risk
| Stage | File | Depends on | Built-in preflight (stops the transaction) | Needs separate approval | Rollback risk |
|---|---|---|---|---|---|
| 0 | `financial-privacy.migration-draft.sql` (#62) | — | 9 function + 6 policy hashes match production (read 2026-12-14); not already applied | — | **No rollback:** forward-fix only (restoring would re-open the gap) |
| 1 | `1-time-foundation.sql` + `1-time-foundation.pilot-mapping.sql` (same transaction) | 0 | Every event has a reviewed zone (verified: a missing one stops it and leaves no trace) | **Cedar Point venue confirmation** | `call_time NOT NULL` can't return once TBD positions exist |
| 2 | `2-booking.sql` | 1 | Backfilled spans may not overlap (unique conflict stops it) | **`btree_gist` installation** (into the `extensions` schema); the `pg_cron` job (written out but not created) | `expired`/`cancelled` must map back to `declined` |
| 3 | `3-finance.sql` | 0, 0b, 2 | No show with >1 live final; no rental with >1 booked offer; no shift on >1 live labor invoice | — | Credit notes must be voided first |
| 4 | `4-gear-readiness.sql` | 3 (order) | Approved quotes match their approved revision | — | Low (functions only, plus a guard trigger) |
| 5 | `5-rooms.sql` | 4 (order) | — (backfill groups spellings by one rule) | — | Low: text `room` untouched |
| 6 | `6-confidential-profiles.sql` | 3 | — | — | Security stage: **forward-fix only** (a rollback would lift confidentiality) |

**App changes that must ship with each stage:**
- **Stage 1 (now transition-safe):** `create_brief` takes `p_time_zone` with a **default of null**, so today's 10-argument call keeps working. A brief with no zone can't be awarded until the planner sets one (`set_brief_time_zone`); there is no Chicago default. The planner form adds a zone picker later. Details: `compatibility.md`.
- **Stages 2, 3 and 6:** the new parameters (`respond_offer.p_tbd_agree`, `send_offer.p_urgency`, `save_invoice.p_credit_for`, `pro_profile.p_token`) all have defaults. **Verified:** today's calls keep working.

## Results on the full schema (as each role, through the real functions)
### Stage 2: booking protection
```
expiry: standard 48 h, urgent 4 h; terms snapshot: Platform default (fee values pending legal review)
concurrent overlapping accepts: first 0 errors; second: ERROR This overlaps a call you already booked. Ask the company to change the call or withdraw one booking.
  confirmed now: A1,A1
back-to-back 16:00 after 08:00+8: ok
TBD offer, plain accept: ERROR This call has no time yet. Confirm you accept a call time to be announced.
TBD offer, with agreement: ok -> tbd_agreed_at set: t
send overlapping offer (day 2 TBD blocks the day): ERROR This person is already booked for an overlapping call
set time on TBD booking (change_call 09:00): ok -> change_pending: t
change_call into overlap (O3 to 07:00, overlaps A1): ERROR The new call overlaps another call this person already booked
accept expired offer: ERROR This offer expired. Ask the company to send it again.
expire_offers as user: ERROR permission denied for function expire_offers
expire_offers (scheduler/service): 1 then 0
cancel booking (crew, with reason): ok -> span removed: 0 ; fee fields: none
event_role after cancel (crew on other bookings still on show): freelancer
```
### Stage 3: change orders and financial integrity
```
start: approved quote 1000, deposit already sent -> billed 300.00
installment 1 (250): ok
installment 2 (250): ok
final 250 (would be 1050): REFUSED: This would invoice more than the client approved (quote plus approved change orders). Add a change or
final 200 (exactly 1000): ok
anything more: REFUSED: This would invoice more than the client approved (quote plus approved change orders). Add a change or
planner names approvers (self, limit 20): ok
approve change of 40 over the limit: REFUSED: This change needs an approver with a higher limit
approve after limit lifted: ok
invoice the approved change (40): ok
credit 100 for installment 1: ok
credit 200 more for installment 1 (300 > 250): REFUSED: This would credit more than invoice INV-2216 (100.00 already credited)
positive credit: REFUSED: A credit note must be a negative amount
credit for another show's invoice: REFUSED: That invoice isn't on this show
re-invoice the credited 100: ok
correct a sent invoice: void installment 2: ok -> reissue 240: ok
mark final paid: ok; void the paid final: REFUSED: Paid invoices cannot be voided in the pilot; credit note on it: ok
billed now 980.00 of 1040.00
in-house tech sends a credit note: REFUSED: Only the production company's office staff can write invoices
two simultaneous labor-invoice sends: 13842100-52ab-468e-9f91-509c320fd088 | ERROR One of these shifts is already on an invoice. Refresh and try ag -> live invoices for the shift: 1
void it: ok -> re-bill: ok
history visible -> planner: client:void,client:status_change
                -> provider: labor_invoice:void,crew_pay:hours_correction
                -> freelancer: crew_pay:hours_correction
                -> in-house tech: 0
provider deletes history: REFUSED: permission denied for table financial_adjustments
change line with unknown category: REFUSED: Unknown category bribes
change line with category 'equipment': ok -> stored: equipment
```
### Stage 4: gear drafting and planner readiness
```
planner approves quote with a discount line: ok
gear sections drafted: 1:Projector package, 3:LED wall
service role edits the approved quote: ERROR:  An approved quote can't be changed. Use a change request.
same-value update allowed: UPDATE 1
planner approves change with a credit line: ok -> change sections: 2:Lectern mic
readiness -> planner: {"gear": "preparing", "sections": 3, "ready_sections": 0}
             production: {"gear": "preparing", "sections": 3, "ready_sections": 0}
             other company: null
planner calls gear_short_exists: ERROR permission denied for function gear_short_exists
planner calls gear_availability: ERROR Not found
production gear_availability still works: 0 rows
```
### Stage 5: rooms and collaborative run of show
```
position room set by production edit: ok -> linked room: Ballroom A
planner adds agenda item: ok
planner adds technical item: REFUSED: Planners add agenda items (doors, sessions, breaks, walk-in). Ask production for technical 
production adds technical item: ok
production edits planner item: REFUSED: This item belongs to the planner side. Propose the change instead.
in-house tech adds item: REFUSED: Only the show's planner or production company can edit the run of show
planner adds cue: REFUSED: Only the production company's office staff can edit cues
production adds cues: ok, ok
window 48 h (first item in ~98 h): freelancer items 0, cues none | provider items 0, cues none | planner items 2, cues none | rival items 0, cues none
planner sets access: REFUSED: Only a production company admin can change run-of-show access
window 120 h: freelancer items 2, cues A1 | provider items 2, cues A1 | planner items 2, cues none | rival items 0, cues none
delete room with items (no force): REFUSED: This room has positions, gear or run-of-show items. Move them first, or delete anyway.
history rows: 4 (planner sees 4, freelancer sees 0)
```
### Stage 6: confidential events and profiles
```
--- confidential controls
other company enables: REFUSED: Only an admin of the show's production or planner company can change this
planner enables: ok; production enables: ok
production lifts its own: ok -> still confidential: t, offline allowed: f
in-house tech reads the log: 0
--- marketplace
outside freelancer sees: Confidential show, Chicago / venue=hidden
--- email for a confidential show
email payload title: (no subject) / vars.title=Update for Confidential show, Chicago
--- profiles
someone else marks it verified: REFUSED: Only your completed bookings with approved hours can be shown as verified work
freelancer shows it (client hidden): ok
member view: [{"city": "Chicago", "month": "2026-12", "position": "A1", "labor_company": "Test Labor", "production_company": null}]
with client shown: [{"city": "Chicago", "month": "2026-12", "position": "A1", "labor_company": "Test Labor", "production_company": "Test Productions"}]
show made confidential: [{"year": 2026, "client": "Confidential client", "position": "A1"}]
public (signed-out) view of a members-only profile: {"name": "Freelancer", "slug": "test-free", "restricted": true}
with share link: keys account_verified,avatar,avatar_pos,background_check,bio,certs,city,cover,cover_is_default,cover_pos,experience,id,languages,name,portfolio,positions,references,resume,resume_name,role_title,service_ar
  reviews/availability present: false/false
bad token: {"unavailable": true}
revoked token: {"unavailable": true}
reference before consent: []
consent (signed out): t -> [{"name": "Dana Lead", "company": "Acme Productions", "relationship": "Show caller"}]
reuse consent token: f
contact email by the owner: ERROR permission denied for table profile_references
pro_profile_core called directly: ERROR permission denied for function pro_profile_core
```
Stage 1 checks:
- a brief without a zone is refused, and today's 10-argument call fails as intended;
- an awarded event inherits the zone, and awarding an old brief with no zone asks for one;
- TBD positions are allowed, and 02:30 on the spring-forward date is refused;
- an event can't exist without a zone.

## Permission tests: where each lives
| Stage | Full-schema harness (local) | Isolated E2E (#49, real Supabase stack) |
|---|---|---|
| 0 | `readmatrix.sh`, `writetests.sh` | `financial-privacy.e2e.mjs`, `cross-company.e2e.mjs` |
| 1–2 | `stage2tests.sh` | `booking-protection.e2e.mjs` |
| 3 | `stage3tests.sh` | `finance-integrity.e2e.mjs` |
| 4 | `stage4tests.sh` | `gear-drafting.e2e.mjs` |
| 5 | `stage5tests.sh` | `rooms-ros.e2e.mjs` |
| 6 | `stage6tests.sh` | `confidential-events.e2e.mjs` (profile cases: add before release) |
