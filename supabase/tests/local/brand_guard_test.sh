#!/usr/bin/env bash
# The brand migration must REFUSE to apply when a table-level write grant exists on orgs/profiles (which a column
# REVOKE would not remove). Local throwaway DB. Run as non-root.
set -euo pipefail
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1); D=$(mktemp -d)
trap '"$BIN/pg_ctl" -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
"$BIN/initdb" -D "$D/data" -U postgres >/dev/null 2>&1; "$BIN/pg_ctl" -D "$D/data" -o "-k $D -p 55438 -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -X -q -v ON_ERROR_STOP=1 -h $D -p 55438 -U postgres -d postgres"
$P -f supabase/tests/local/pilot_stub.sql; $P -f supabase/migrations/20261213100000_workspaces_flag.sql
for g in "grant update on public.profiles to authenticated" "grant insert on public.orgs to authenticated" "grant update on public.orgs to anon"; do
  $P -c "begin; $g; commit;" >/dev/null
  if $P -f supabase/migrations/20261213130000_brand_overrides.sql >/tmp/bg.out 2>&1; then echo "FAIL migration applied despite: $g"; exit 1
  elif grep -q "would bypass the accent column protection" /tmp/bg.out; then echo "PASS migration refused with: $g"; else echo "FAIL wrong error for: $g"; cat /tmp/bg.out; exit 1; fi
  $P -c "${g/grant/revoke}" >/dev/null 2>&1 || $P -c "$(echo "$g" | sed 's/grant/revoke/; s/ to / from /')" >/dev/null
done
$P -f supabase/migrations/20261213130000_brand_overrides.sql >/dev/null && echo "PASS migration applies once no table-level write grant exists"
Q="psql -X -qtA -h $D -p 55438 -U postgres -d postgres -c"
$P -f supabase/rollback/20261213130000_brand_overrides_disable.sql >/dev/null
[ "$($Q "select status from public.feature_flags where key='brand_overrides'")" = off ] && [ "$($Q "select has_function_privilege('authenticated','public.set_my_accent(text,text)','execute')")" = f ] && echo "PASS disable: flag off, RPCs revoked" || echo "FAIL disable"
$P -f supabase/rollback/20261213130000_brand_overrides_rollback.sql >/dev/null
[ "$($Q "select count(*) from information_schema.columns where table_schema='public' and column_name in ('accent_color','accent_source')")" = 0 ] && [ "$($Q "select count(*) from pg_proc where proname like 'brand\_%' or proname in ('accent_passes','set_org_accent','set_my_accent')")" = 0 ] && echo "PASS rollback: columns and functions removed" || echo "FAIL rollback"
[ "$($Q "select count(*) from public.feature_flags where key='workspaces'")" = 1 ] && echo "PASS rollback: other flags untouched" || echo "FAIL other flags"
