# Financial security release package: client finance (migration 0) and crew pay and roster notes (migration 0b)

**For independent security review.** Nothing here has been applied, merged or deployed. Approvals: decision 1 (#12 7722109781) and items 1–2 (#12 7723731707). The evidence behind each line is in [financial-privacy-fix.md](financial-privacy-fix.md).

## 1. What ships, in one window
| Part | Contents | Kind of change |
|---|---|---|
| App (#62) | Server-side finance gates: money page, show page, billing, requests, all money actions. Fail closed. | Code |
| Migration 0 | `financial-privacy.migration-draft.sql`: finance grants and log; RLS for quotes, invoices, revisions, quote requests and finance activity; 7 RPCs; tasks; notifications | One transaction with a preflight |
| Migration 0b | `crew-compensation-privacy.migration-draft.sql`: payroll grants and log (separate); roster rate column grant revoked; `labor_crew`, `my_roster_terms`, `offer_pay`, crew invoices, bill rates | One transaction with a preflight |
| Screens (#64) | Grant and revoke screens with reasons and history. **Not in this release:** ships off; switched on later with owner approval. | Code, disabled |

## 2. Access after release
| Account | Client finance | Crew pay | Roster notes |
|---|---|---|---|
| Company admin | Read and write | Read | Read |
| Labor coordinator (production) | Read and write (office staff) | Read | Read |
| In-house tech | None | Own only | None |
| Tech with a finance grant | Read only | Own only | None |
| Member with a payroll grant | As their role allows | Read (in-house) | None |
| Planner | Their own quotes and invoices | None | None |
| Labor company: labor department (all current members after the backfill) | None | Their company | Their company |
| Labor company: member taken out of the department | None | Own only (with a payroll grant: read) | None |
| Booked freelancer | None | Own only | None |

## 3. Preflight (built into each file; stops the transaction with nothing applied)
- **Migration 0:** 9 function hashes, 6 policy hashes, and a check that it isn't already applied.
- **Migration 0b:** 7 function hashes, 4 policy hashes, the `labor_roster` column grants, the `memberships` triggers, and a check that it isn't already applied.
- **Strict order (director, 2026-12-15):** 0b also refuses unless migration 0 is applied exactly as reviewed: both grant/log tables exist and 3 function hashes match. **Tested:** 0b alone is refused with nothing applied; a changed `sees_client_finance` is refused; 0 then 0b applies cleanly. The pay suite is identical to the approved results.
- **Production state:** all hashes were read from production (read-only) and match the local full schema.
- **Tested:** clean apply passes. Re-run, a changed function, a changed policy and a changed grant each stop the transaction.
- **Before the window (people):**
  - confirm a point-in-time restore point exists;
  - re-read the hashes (read-only);
  - count in-house techs.

## 4. Release steps
1. Independent review of #62. Reviewers can reproduce everything with `tests/fullschema/` (#49).
2. Deploy the app (#62). It is safe on today's database: it fails closed.
3. `psql -v ON_ERROR_STOP=1 -f financial-privacy.migration-draft.sql`
4. `psql -v ON_ERROR_STOP=1 -f crew-compensation-privacy.migration-draft.sql`
5. Post-release checks (section 6).
6. Record both changes as migration files after #55, as the migration-history process describes.

## 5. Recovery: forward-fix only
Restoring the old permissions would re-open the disclosure, so it is never a recovery step.
- **App:** it can be reverted on its own; the database stays protective.
- **Database:**
  - each file is all-or-nothing;
  - once committed, fix forward: correct a grant through the functions, or replace one function while keeping its access check.

## 6. Post-release checks (each role through the app, plus read-only SQL)
**In-house tech:**
- `/events/<id>/money` returns 404;
- no prices on the show page;
- `select count(*) from quotes` = 0;
- `select default_rate from labor_roster` is refused;
- `labor_crew` shows only their own rate;
- `my_roster_terms()` shows their own rate.

**Admin and labor coordinator:** unchanged.

**Booked crew and labor accounts:** no finance activity entries.

**Quote notices:** skip techs.

## 7. Disclosure reviews (production, read-only)
| Data | Finding |
|---|---|
| Client finance activity | 13 entries (Dec 1–5, no amounts) were visible to 1 labor and 2 crew test accounts. Viewing can't be established. Hidden after release. |
| Client finance notifications and emails | None to the wrong people |
| Crew pay and notes | None: no non-coordinator member where rates or notes exist; notices with amounts went only to coordinators |
| Exports | Platform admin only, totals |

## 8. Reviewer checklist
- [ ] Every new SECURITY DEFINER function sets `search_path = ''` and checks the caller.
- [ ] Grant and log tables: RLS on; no INSERT, UPDATE or DELETE for users; reads limited to the person and their admins.
- [ ] Grant functions refuse self-grant, non-admins, other companies, non-members and a missing reason.
- [ ] Nothing restores the old reads; there is no rollback block.
- [ ] Every app call still resolves (`rpccompat.py`: 431 calls).
- [ ] The full-schema results reproduce (`readmatrix.sh`, `writetests.sh`, `paytests.sh`).
