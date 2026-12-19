#!/usr/bin/env bash
# Landing publish / rollback on a THROWAWAY local Postgres (never the pilot): applies the real landing migrations, loads
# the real published v3 document, then runs the same steps as the admin editor: save the suggested-copy draft -> publish ->
# restore version 3 -> publish again, and checks the page is back exactly as it was. Needs Postgres 16 binaries.
# Usage (from the repo root): bash tests/mock/landing-publish-db-check.sh
set -euo pipefail
PG=/usr/lib/postgresql/16/bin; D=$(mktemp -d /tmp/lpdb.XXXXXX); PORT=55433
"$PG/initdb" -D "$D/data" -U postgres >/dev/null
"$PG/pg_ctl" -D "$D/data" -o "-p $PORT -k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
trap '"$PG/pg_ctl" -D "$D/data" stop -m fast >/dev/null' EXIT
Q() { psql -h "$D" -p $PORT -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
# Minimal stand-ins for the Supabase pieces the landing migrations use (auth, storage, admin checks, audit, pages).
Q <<'SQL'
create role anon; create role authenticated;
create schema auth; create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (bucket_id text); alter table storage.objects enable row level security;
create function public.admin_can(text) returns boolean language sql as $$ select true $$;
create function public.admin_require(text) returns void language sql as $$ select $$;
create function public.admin_require_fresh(text) returns void language sql as $$ select $$;
create function public.platform_public() returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.audit_admin_change() returns trigger language plpgsql as $$ begin return null; end $$;
create table public.content_items (kind text, slug text, status text, published_version int, publish_at timestamptz, unpublish_at timestamptz);
SQL
Q -f supabase/migrations/20261209100000_landing_page.sql >/dev/null
Q -f supabase/migrations/20261209160000_login_page_settings.sql >/dev/null
V3=$(cat tests/unit/fixtures/landing-published-v3.json)
# The suggested-copy draft exactly as loadSuggestedCopy builds it (and as publishLanding saves it, without the undo copy).
NEXT=$(node --experimental-strip-types --no-warnings -e '
  const L = await import("./src/lib/landing.ts"); const d = JSON.parse(process.argv[1]);
  const next = { ...d, ...L.platformOf(d), hero: { ...d.hero, ...L.SUGGESTED_COPY.hero }, join: { ...d.join, ...L.SUGGESTED_COPY.join }, ecosystem: { ...d.ecosystem, ...L.SUGGESTED_COPY.ecosystem } };
  console.log(JSON.stringify(next));' --input-type=module "$V3")
Q -v v3="$V3" -v next="$NEXT" <<'SQL'
update public.landing_content set draft = :'v3'::jsonb, published = :'v3'::jsonb, version = 3 where key = 'home';
insert into public.landing_versions (version, content) values (2, '{}'), (3, :'v3'::jsonb);
select public.admin_landing_save(:'next'::jsonb);
do $$ begin assert (select published->'hero'->>'title1' from public.landing_content) = 'THE AV INDUSTRY', 'saving a draft must not change the live page'; end $$;
select 'published version ' || public.admin_landing_publish();
do $$ begin assert (select published->'hero'->>'title1' from public.landing_content) = 'ONE INDUSTRY. ONE CONNECTED ECOSYSTEM.', 'new headline live'; end $$;
select public.admin_landing_restore(3);
select 'published version ' || public.admin_landing_publish();
do $$ declare v jsonb := (select content from public.landing_versions where version = 3); begin
  assert (select published from public.landing_content) = v, 'rollback: live page is exactly version 3 again';
  assert (select count(*) from public.landing_versions) = 5, 'every publish kept in history (2, 3, 4, 5 + seed 1)'; end $$;
select 'size of suggested draft: ' || length(:'next') || ' of 60000';
select 'OK: save keeps live page; publish -> v4 new headline; restore 3 + publish -> v5 identical to v3';
SQL
