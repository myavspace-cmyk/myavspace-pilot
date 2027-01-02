#!/usr/bin/env bash
set -euo pipefail
psql -X -v ON_ERROR_STOP=1 -f tests/db/share-marketing/stubs.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20270102001727_share_marketing.sql
psql -X -v ON_ERROR_STOP=1 -f tests/db/share-marketing/behaviour.sql
psql -X -v ON_ERROR_STOP=1 -f tests/db/share-marketing/referral-stubs.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20270102020127_workstation_referral_chats.sql
psql -X -v ON_ERROR_STOP=1 -f tests/db/share-marketing/referrals.sql
