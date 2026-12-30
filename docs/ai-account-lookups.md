# Live account lookups

The optional `ai_account_lookups` switch adds read-only answers to the metered
assistant. It requires `ai_usage_enforcement`, `voice_assistant`, an approved
provider key and the existing pilot allowlist. The switches are off unless
explicitly configured. No database migration is needed for these lookups.

## Supported questions

- Personal calls and offers, including freelancer and in-house technician schedules
- Planner events and planner or production quote request statuses
- Production and labor office crew assignments and staffing requests not marked filled
- Current-month aggregate AI usage for authorized billing administrators

Company lookups require the plan's advanced assistance setting. Personal
schedule lookups are available on basic plans. Company lookups require a single
company membership to avoid selecting the wrong workspace. In-house technicians
cannot use office lookups. The existing finance permission check also applies
to production quote requests.

Queries use the signed-in user's Supabase session and existing row policies
and permission-checked RPCs. The server selects fixed fields and filters by the
authenticated user or verified membership. Record contents are returned to the
user directly and are not included in the model prompt. The assistant cannot
change records, send offers or make bookings.

The initial intent recognizer supports common English questions. It accepts
today, tomorrow, this week, next week, this month and a single ISO date. The
default window is the next 14 days. Quote statuses without a date are the
most recent 20 requests. Staffing requests are reported by their recorded
status, which may require confirmation on the schedule page. Large results
require a narrower date range.

## Controlled activation

1. Review and merge the code, then confirm the usage migration and deployment.
2. Obtain owner approval for the test accounts and provider usage. Configure
   the existing pilot allowlist and approved project key securely.
3. With approval, add `ai_usage_enforcement` and `ai_account_lookups` to the
   existing `MAVS_FEATURES` value alongside `voice_assistant`.
4. Test each role, including an in-house technician, an unauthorized user,
   multiple memberships and cross-company records. Check usage and actual costs
   in AI Costs before widening access.
