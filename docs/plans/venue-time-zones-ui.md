# Venue time zones in the planner flow (switch `venue_time_zones`, OFF by default)

**Owner decision 3:** every event uses its venue's own time zone, and there is no default zone. The database side is stage 1 (`migration-drafts/1-time-foundation.sql`, #46). This PR is the app side.

## With the switch on (only after stage 1 is applied)
- **Find AV Services form:** a required "Venue time zone" choice. Nothing is pre-selected. Common zones (including Denver) are listed first, then every IANA zone.
- **Sending:** the zone is sent as `create_brief(..., p_time_zone)`. A bad zone is refused before the database is called, and the database checks it again.
- **Awarding a request that has no zone yet** (for example, made before stage 1): the award button carries the same required picker. The app calls `set_brief_time_zone` first, then `select_quote_request`, so the new show gets the venue's zone.

## With the switch off (today)
Exactly today's behaviour and calls:
- the 10-argument `create_brief`;
- `time_zone` is not read, because that column doesn't exist before stage 1.

## Order
1. Apply database stage 1.
2. Deploy this PR (off).
3. Switch `venue_time_zones` on (owner approval).

Switching it on before stage 1 would break sending requests: `create_brief` with 11 arguments doesn't exist yet. `compatibility.md` in #46 shows that failure.

## Verified
**Unit tests** (`tests/unit/venue-time-zones.test.mjs`):
- the zone names are real;
- there is no default;
- bad zones are refused;
- with the switch off, the calls and reads are today's;
- the zone is set before awarding.

**Full schema, stage 1, as the planner:**
- the page's read works with the switch on;
- awarding without a zone is refused;
- a rival company can't set the zone;
- the planner sets Denver, then awards, and the event gets America/Denver.

**With the switch off,** the page's read works on today's schema, which has no `time_zone` column.

**Typecheck and build:** run in CI.
