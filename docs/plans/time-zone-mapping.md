# Pilot events: venue city and IANA time zone (for review)

**Owner decision 3** (#12 7722109781): venue-specific time zones. Every pilot event is verified before migration 1, with **no blanket Chicago default**.

The data comes from a read-only lookup of the pilot (`events`: name, venue, city), 2026-12-15. Zones are taken from the city and state. US zone boundaries follow state and county lines; Chicago, Denver and Austin are each wholly in one zone.

| Event (id prefix) | Name | Venue | City | Dates | Proposed IANA zone | Confidence | To confirm |
|---|---|---|---|---|---|---|---|
| `275212cc` | Fall Client Mixer | Lakeshore Loft | Chicago, IL | 2026-11-28 | `America/Chicago` | High | — (past show) |
| `afceb24c` | Harborview Leadership Retreat | Harborview Hotel, Ballroom A | Chicago, IL | 2026-12-02 | `America/Chicago` | High | — (past show) |
| `7ae7df1c` | Northwind Partner Summit | Lakeshore Convention Hall B | Chicago, IL | 2027-01-14 → 15 | `America/Chicago` | High | Venue address |
| `c814d57d` | Riverside Tech Expo | Riverside Convention Center | Chicago, IL | 2027-01-20 → 21 | `America/Chicago` | High | Venue address |
| `f75f4c9c` | Maple Leaf Awards Night | The Maple Room | Chicago, IL | 2027-01-28 | `America/Chicago` | High | Venue address |
| `07b25c70` | Cedar Point Gala | The Granary Ballroom | **Denver, CO** | 2027-02-06 | **`America/Denver`** (Mountain) | High for the city; **check the venue** | The name "Cedar Point" suggests Ohio (Eastern), but the record says Denver. Confirm the venue's real city. |
| `266ac6b3` | Lakeview Product Launch | Riverside Pavilion | Austin, TX | 2027-02-18 → 19 | `America/Chicago` (Central) | High | Venue address |

**Why this matters:**
- A Chicago default would have put the Denver show **one hour off**: an 08:00 call stored as 07:00 Mountain.
- Austin is Central, so its zone is the same as Chicago's. That's correct, but it's now a verified mapping rather than a default.

## How the migration uses this (`time-foundation.draft.sql`)
- `events.time_zone` is added **without a default** and set from this table by event id.
- **Preflight:** if any event is unmapped, or the id prefixes aren't unique, the migration stops. **Verified** in a throwaway local Postgres: with one unmapped event, the single-transaction run failed and left no trace.
- Then the column is set `NOT NULL`, and a trigger rejects names that aren't real IANA zones (verified: `Mars/Olympus` refused).
- **New events:**
  - The only creation path is `select_quote_request` (awarding a brief). It copies `briefs.time_zone`.
  - `create_brief` requires a zone. The app suggests one from the city, and the planner confirms it.
  - An event can't be created without a zone (verified: the insert is refused).
- **Before running:** re-run the lookup. Any event created since this table was made must be added and reviewed.


## Cedar Point Gala (`07b25c70`): venue check (2026-12-15)
**Decided (owner, #12 7723731707):** this is a fictional pilot event, so `America/Denver` follows the recorded city. Pilot records stay unchanged until a migration is authorized. Authoritative mapping: `docs/plans/migration-drafts/1-time-foundation.pilot-mapping.sql` (#46).

- **Recorded:** venue "The Granary Ballroom", city "Denver, CO". The pilot record has **no street address field**, only the venue name and city.
- **Public sources:** web searches found **no venue named "The Granary Ballroom" in Denver**.
  - The best-known "Granary" event venues are in **Salt Lake City, Utah** (Granary Live, 742 S 500 W; Granary Row, 330 S 700 W) and Edinburgh. Salt Lake City is also Mountain Time (`America/Denver`), the same zone.
  - "Cedar Point" is best known as the amusement park in **Sandusky, Ohio** (Eastern, `America/New_York`).
- **Conclusion:** the venue can't be confirmed from public sources and may be fictional pilot data. **Conflicting signals:** the record says Denver; the event name points to Ohio.
- **Proposed zone:** `America/Denver`, consistent with the recorded city (and with Salt Lake City, should the venue actually be there).
- **Before migration 1:** the planner or production company confirms the venue's real address. If it's in Ohio, the mapping becomes `America/New_York`.
- **Pilot records were not changed.**
