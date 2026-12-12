# Technical proposals: revision 3, for safeguard review

**Product approval:** the founder approved all four (Issue #12, comment 7654684171, on docs head `dd4d8f7`).

**Technical approval:** pending. Revision 3 answers comment 7655140857. Each document ends with a "Revision 3" section that supersedes earlier text where they differ.

**Nothing is implemented. No migration is applied.**
- Every feature ships with its flag `off`.
- Every pilot database or policy change needs a separate, exact migration approval.

| # | Proposal | Flag | Database | Key safeguards |
|---|---|---|---|---|
| 0 | [Common safeguards](00-common-safeguards.md) | — | — | approval gates; flags enforced in RLS and RPCs; definer-function standards; isolated CI dry-run (local Supabase stack, no pilot access); negative tests; rollback; cost |
| 1 | [Room run of show](01-room-run-of-show.md) | `ros` | `event_rooms`, `ros_items`, `ros_access`, `ros_notify_log`; `staffing_requests.room_id` with a composite FK (`on delete set null (room_id)`); `events.timezone` | composite event/room FKs; time zone, DST gap and overlap, overnight; per-room locking and versions; transactional audit; deduplicated room notifications; delegated viewer/editor matrix; validated import |
| 2 | [Room floor plans](02-room-floor-plans.md) | `floor_plans` | `room_plans`, `room_plan_pins`; private bucket `room-plans` | path bound to the row; reserve → upload → magic-byte verify → locked publish; read and sign checks; immutable objects; orphan cleanup and 1-year retention through the Storage API |
| 3 | [Workspace switching](03-workspace-switching.md) | `workspaces` | flag only (optional `profiles.default_workspace`) | membership re-validated on every request and action; revoked and forged cookies; explicit org binding for writes; no grants; financial separation; inventory of 31 call sites; cache guard |
| 4 | [Branding and colors](04-branding-and-color-overrides.md) | Phase A: none; Phase B: `brand_overrides` | Phase B: `orgs.accent_color`, `profiles.accent_color`, `accent_source` | Phase A tokens with no database; logo, 4px and Merriweather preserved; AA contrast in both modes (TypeScript and SQL); hex only; brand → company → personal precedence; admin-only org and self-only profile; column grants revoked |

**Engineering estimate:** about 13 to 18 days for all four.
