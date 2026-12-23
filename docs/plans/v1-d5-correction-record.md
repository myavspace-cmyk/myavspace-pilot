# V1 atomic-award correction

**Draft only. Production HOLD.** Source: #89
`0e2f20361044dc16af162795fe20d5d50e883ff3`.
The D5 foundation is a new revision, not the recovered #86 blob.

- Prior D5: `5a0ea7f5169230b77903d438c77103fa67faee05`
- Proposed D5: `e63886c6ce07be03d455bbb4534fd27b5d0e5ea9`
- Mapping: `28c2fd76e30b134f000da854f9984cb5d105ef05`

The award locks the brief before the request, rechecks their association and
membership, and sets the zone and creates the event in one transaction.
A conflicting zone requires confirmation IS TRUE. The setter permits an
initial value or an identical value on an open brief only. The app sends one
RPC and rejects invalid supplied zones. Legacy p_req-only calls still work
when the brief has a zone. Old clients that use two calls retain a transition
window until the new app is deployed.

The rollback restores the one-argument function and retains added columns
and data. The re-apply draft requires the reviewed mapping in the same
transaction. It refuses unexpected retained schema, missing or conflicting
mappings, and invalid zones. Re-apply restores functions and grants and
preserves retained values. Review function ownership and ACLs with the same
role used for the forward migration. New rows require an updated reviewed
mapping before re-apply.

The writer inventory, lock order, schema cache refresh, forward/rollback/
re-apply equivalence, DST coverage and PostgreSQL benchmark require an
independently approved disposable database run. Test both lock orders for
award/close and award/setter, confirmation NULL/false/true, invalid input,
unauthorized access and legacy RPC resolution. No SQL execution is approved.

The inactive activation checker binds each placeholder by key. Its
parent/tree checks do not prevent a reset and re-push; single use remains
procedural. Independent G3, database and E2E gates remain open.

## Source writer inventory

A read-only scan of the 73 pinned `supabase/migrations` files found the
following writers in `20261201034941_pilot_find_av.sql`. The scan covers
literal INSERT/UPDATE/DELETE references and cannot establish live grants or
exclude dynamic SQL. Verify the catalog and effective permissions in the
separately approved disposable run.

| Function | Writes and lock order |
|---|---|
| create_brief | Inserts brief then quote requests |
| respond_quote_request | Locks request, reads brief, updates request |
| withdraw_quote_request | Locks request, reads brief, updates request |
| select_quote_request | Revised to lock brief then request, update both |
| close_brief | Locks brief, updates brief then requests |
| set_brief_time_zone | Locks and conditionally updates brief |

D5 replaces create_brief and adds the setter. The quote notification trigger
also fires on request writes. Inspect effective grants, RLS policies, other
functions and triggers in the isolated catalog. Request-only writers read the
brief without locking it. Concurrent award/close and award/setter checks are
required in both orders. Direct table access and owner/ACL equivalence remain
runtime verification items.
