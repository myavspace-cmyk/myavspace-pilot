# Proposed D5 correction record

**Draft only.** Baseline PR #88 `1f1b9003dad40b5e76d2633a4fc7fa1a28f68d0c`.
The original #86 D5 source was recovered unchanged from #46. This revision
changes its contents and must not be described as unchanged. Original blob
`e9dc929a9e36cba07ca0d733c5aec0a94c7e5cbf`; proposed blob `5a0ea7f5169230b77903d438c77103fa67faee05`.
Mapping blob `28c2fd76e30b134f000da854f9984cb5d105ef05` is unchanged.

## Compatibility rollback and re-application

The rollback draft retains the added columns and values, restores the earlier
functions and removes D5 helpers. It refuses a rollback with TBD rows. Roll back
the app first. Retained zone columns lose their validation triggers, so restrict
writes and validate all values before re-application.

A separately reviewed re-apply migration is required. Do not rerun the original
D5 script. In a single transaction, verify the exact retained column types,
nullability, constraints, ownership and absence of conflicting D5 objects.
Check the reviewed mapping against retained values and refuse mismatches.
Recreate validation triggers and helpers, restore D5 functions and privileges,
backfill only missing values, verify all event zones, and restore the D5
nullability rules. Preserve existing metadata. Stop on any unexpected schema or
data. A disposable forward/rollback/re-apply test is required before approval.
This document does not authorize execution or production data access.

The sampled DST algorithm needs PostgreSQL benchmarks and validation against the
supported date/zone range. Confirm hour bounds with the owner. Reconcile the
new candidate's complete path/blob inventory, CI, workflow activation verifier
and independent G3 review. G2 only carries forward if its script and lock remain
unchanged. G4 and G5 remain separately gated.
