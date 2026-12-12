#!/usr/bin/env bash
# TypeScript/SQL parity for accent derivation: every vector in tests/fixtures/contrast-vectors.json (produced by
# src/lib/contrast.ts) must match public.brand_derive / accent_passes exactly (local throwaway DB). Run as non-root.
set -euo pipefail
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1); D=$(mktemp -d)
trap '"$BIN/pg_ctl" -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
"$BIN/initdb" -D "$D/data" -U postgres >/dev/null 2>&1; "$BIN/pg_ctl" -D "$D/data" -o "-k $D -p 55437 -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -X -q -v ON_ERROR_STOP=1 -h $D -p 55437 -U postgres -d postgres"
$P -c "create role anon; create role authenticated;" >/dev/null
# Only the pure functions are needed: extract them from the migration (between the two markers).
sed -n '/---------- contrast math/,/---------- RPCs/p' supabase/migrations/20261213130000_brand_overrides.sql > "$D/math.sql"
$P -f "$D/math.sql"
$P -v v="$(cat tests/fixtures/contrast-vectors.json | tr -d '\n')" -t -A <<'SQL'
with v as (select x->>'hex' hex, x->'light' l, x->'dark' d, (x->>'passes')::boolean p from jsonb_array_elements(:'v'::jsonb) x),
bad as (select hex from v where public.brand_derive(hex, 'light') is distinct from (case when jsonb_typeof(l) = 'null' then null else l end)
                         or public.brand_derive(hex, 'dark') is distinct from (case when jsonb_typeof(d) = 'null' then null else d end)
                         or public.accent_passes(hex) is distinct from p)
select case when count(*) = 0 then 'PASS parity: ' || (select count(*) from v) || ' vectors identical'
            else 'FAIL parity: ' || count(*) || ' differ, e.g. ' || string_agg(hex, ',') end from bad;
SQL
