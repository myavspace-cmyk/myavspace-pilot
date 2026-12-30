# AI usage enforcement

The opt-in `ai_usage_enforcement` feature uses server-mediated voice turns and
text requests. Keep `voice_assistant`, an approved OpenAI project key and the
existing pilot user allowlist configured for the pilot. With enforcement on,
the legacy direct Realtime session endpoint rejects requests. With it off, the
existing allowlisted Realtime pilot remains unchanged and is not metered.

## Allowances

The database resolves the account's existing plan and its AI limits. For users
in a company, the first organization by ID is the payer, matching the existing
plan selection logic. Each member receives their own monthly allowance for
that payer. This does not allocate purchased seats or pool minutes across a
company. Accounts without a plan use the existing Basic fallback only for
individual and planner accounts. Suspended, canceled, expired and unconfigured
plans cannot use the assistant.

Periods reset at midnight UTC on the first of each month, including for annual
plans. A text turn consumes one message. A voice turn consumes one message and
the recorded input duration, rounded up to the next second. Responses are
limited to 600 characters. The user can read them aloud using a local device
voice when available. Device speech does not consume recorded minutes.
Each recording is limited to 15 seconds. The server
validates the PCM WAV structure and computes duration from its bytes.

The database reserves usage atomically before any provider call. Reservations
remain charged if processing fails or the browser disconnects, to prevent
unlimited retries. The interface displays remaining allowance and the reset
date. Billing administrators can see aggregate monthly usage under AI Costs.
Provider-reported costs remain separate from usage counts.

## Review and rollout

1. Review and separately approve the Supabase migration. Apply it through the
   established migration workflow and reconcile the recorded version if the
   connector assigns its own version.
2. Run the local SQL test against a disposable, migrated database with a seeded
   eligible account. The test rolls back all changes. Test simultaneous
   reservations in separate local sessions before rollout.
3. Verify the allowlist, account approval, email verification, and provider
   project credentials. Obtain approval for any live provider test and costs.
4. With owner approval, add `ai_usage_enforcement` to the existing
   `MAVS_FEATURES` value. Test text, recording, limits, failed requests, reset
   dates, and local device speech using the allowlisted accounts.
5. Review actual provider costs and usage before widening the allowlist.

This change does not activate the feature, change prices, create purchases,
enforce a global dollar budget, or grant access to account records. The
assistant remains a navigation guide. Real-time streaming and interruptions
are unavailable in the metered turn-based mode.

## Local SQL test

Run only against a disposable local database with an active eligible test user.
Set `LOCAL_DATABASE_URL` to that local database and provide its seeded user ID.

    psql "$LOCAL_DATABASE_URL" -v ON_ERROR_STOP=1 -v test_user=USER_UUID -f tests/sql/ai-usage-local.sql
