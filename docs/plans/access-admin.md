# Finance and pay access screens (switch `access_admin`, OFF by default)

**Stacked on #62:** it uses the grant functions from migrations 0 and 0b.

**Where:** `/team/access`. When the switch is on, the Team page links to it for admins of production and labor companies. When the switch is off, the page returns 404 and the action refuses before reading anything.

## What it does
For each company you administer, the page has two read-only grants, each with its own function, table and log. Client finance applies to production companies; crew pay applies to production and labor companies, which follow one rule since migration 0b.

| Grant | Database function | Opens | Never opens |
|---|---|---|---|
| Client finance | `set_finance_access` (migration 0) | Reading this company's client quotes, invoices and totals | Writing or sending them |
| Crew pay | `set_payroll_access` (migration 0b) | In-house crew rates, booking pay, crew invoices | Private roster notes; recording payment |

**Each person row:**
- the current state, with the grant date and reason;
- a reason field (required, up to 500 characters);
- a Grant or Remove button.

Every change lands in **Change history**: when, who, granted or removed, the reason, and by whom.

**Who appears:**
- **Not shown:** your own row; admins (they already have both); labor-department members for crew pay (they already see it).
- **Labor companies:** the crew-pay grant appears for members outside the labor department (Team page: "No crew pay or notes"). Department members already see pay.

## Enforced twice
1. **In the app:** the shared rules in `src/lib/access-admin.ts` give a clear message. They refuse:
   - your own row;
   - a company you don't administer;
   - a missing or over-long reason;
   - an unknown kind or a malformed id;
   - a kind that doesn't apply to the company.
2. **In the database functions:**
   - the caller is an admin of that company;
   - it is never their own access;
   - a reason is given;
   - the target is a current member;
   - removing a grant that doesn't exist is refused;
   - grant and log tables can't be written directly.

**Before the migrations are applied:** if the database update isn't applied, the page says so and shows no controls; any other load error shows an error and no controls (fails closed).

## Verified
**Unit tests** (`tests/unit/access-admin.test.mjs`) cover the rules and the wiring:
- the switch is off by default;
- the page and the action both check it;
- input is validated before any database call;
- there are no direct table writes;
- your own row is never offered.

**Full schema** (migrations 0 + 0b, fictional seed, each account calling the same functions and queries the page uses):

| Account | Reads company D's finance grants / log, then pay grants / log |
|---|---|
| D admin | 1/1, 1/4 |
| Rival-company admin | 0/0, 0/0 |
| D tech who is also a rival admin | 0/0, 0/0 |
| D tech holding a finance grant | Only their own grant (1/0), no log |
| D labor coordinator | 0/0, 0/0 |

**Results through the database functions:**
- A rival admin granting in D is refused.
- Self-grant is refused, for both kinds.
- Removing a grant that doesn't exist is refused.
- A tech granted finance reads company D's quotes and totals, but saving a quote is still refused.
- Change-history names are visible to the admin.

**Not run here:** typecheck and build need the full app dependencies, so they run in this PR's CI.

**Labor company B (full schema):**
- the admin takes a staff member out of the labor department: 0 pay rows, 0 notes;
- the admin grants crew pay: rates, booking pay and invoices are visible, notes are not;
- the staff member puts them back in the department: notes return;
- crew booking is unchanged throughout.

## Turning it on
**Owner approval required.** Turning it on is a configuration change: add `access_admin` to `MAVS_FEATURES`. Only do this after migrations 0 and 0b are applied.
