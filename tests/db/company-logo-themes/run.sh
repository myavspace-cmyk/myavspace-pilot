#!/usr/bin/env bash
set -euo pipefail
psql -X -v ON_ERROR_STOP=1 -f tests/db/company-logo-themes/stubs.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261224044438_v1_company_branding.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20270101231008_company_logo_themes.sql
psql -X -v ON_ERROR_STOP=1 -f tests/db/company-logo-themes/behaviour.sql
