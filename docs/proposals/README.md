# Technical proposals (awaiting founder approval)

None of these are implemented. Each one needs separate approval because it changes the database, permissions or the global theme.

| # | Proposal | Database | Permissions | Theme |
|---|---|---|---|---|
| 1 | [Structured room-specific run of show](01-room-run-of-show.md) | new tables `event_rooms`, `ros_items`; nullable `staffing_requests.room_id` | new RLS reusing `can_view_event` and production-staff rules | — |
| 2 | [Room-specific floor plans](02-room-floor-plans.md) | new tables `room_plans`, `room_plan_pins`; storage policy on the existing private bucket | same as event files | — |
| 3 | [Workspace switching for dual-role accounts](03-workspace-switching.md) | none required (cookie); optional `profiles.default_workspace` | **no grants: a view filter only**; actions still check roles | — |
| 4 | [Consistent branding with company and personal colors](04-branding-and-color-overrides.md) | Phase B: `orgs.accent_color`, `profiles.accent_color`, `accent_source` | company admins set the company accent | **global**: tokens, 4px, type; overrides with an AA contrast check |

All four would ship behind Feature Management switches, off by default, with rollback by switching off.
