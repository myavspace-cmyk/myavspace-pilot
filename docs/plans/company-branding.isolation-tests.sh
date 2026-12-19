#!/bin/sh
# Company branding: tenant-isolation tests for the migration draft, run on a throwaway full-schema copy (never the
# pilot). Needs the #49 harness database "seeded" and tests/fullschema/as.sh (run SQL as a signed-in user).
#   sh company-branding.isolation-tests.sh <db> <migration.sql> <rollback.sql>
# Prints one line per check: PASS/FAIL, what, and what came back.
DB=$1; MIG=$2; RB=$3; AS=${AS:-/tmp/full/as.sh}
P="psql -h /tmp -p 5499 -U postgres -At -d $DB"
u() { printf '00000000-0000-4000-8000-0000000000%s' "$1"; }
D=a0000000-0000-4000-8000-00000000000d; E=a0000000-0000-4000-8000-00000000000e
A=a0000000-0000-4000-8000-00000000000a; B=a0000000-0000-4000-8000-00000000000b
pass=0; fail=0
chk() { # chk <name> <expected-regex> <actual>
  if printf '%s' "$3" | grep -Eq "$2"; then pass=$((pass+1)); echo "PASS $1"; else fail=$((fail+1)); echo "FAIL $1 -> $3"; fi; }
up() { $AS $DB "$(u $1)" "insert into storage.objects (bucket_id, name, owner) values ('org-logos', '$2', auth.uid()) returning 'uploaded'"; }
del() { $AS $DB "$(u $1)" "with d as (delete from storage.objects where bucket_id = 'org-logos' and name = '$2' returning 1) select 'deleted=' || count(*) from d"; }
set_() { $AS $DB "$(u $1)" "select 'saved' from (select public.set_org_branding('$2', $3, $4, $5, ${6:-false})) x"; }
see() { $AS $DB "$(u $1)" "select coalesce(string_agg(o.name, ',' order by o.name), 'none') from public.org_branding b join public.orgs o on o.id = b.org_id"; }

# Compatibility before: existing accounts and data untouched by the migration.
before=$($P -c "select md5(string_agg(t::text, '|' order by t::text)) from (select * from public.orgs) t")
chk "migration applies in one transaction" "^COMMIT$" "$($P -v ON_ERROR_STOP=1 -f $MIG 2>&1 | tail -1)"
chk "second run refused by preflight" "PREFLIGHT: already applied" "$($P -v ON_ERROR_STOP=1 -f $MIG 2>&1)"
chk "orgs unchanged" "^$before$" "$($P -c "select md5(string_agg(t::text, '|' order by t::text)) from (select * from public.orgs) t")"
chk "no branding rows until a company sets them" "^0$" "$($P -c "select count(*) from public.org_branding")"
chk "bucket private, 512 KB, no SVG" "^f\|524288\|\{image/png,image/jpeg,image/webp\}$" "$($P -c "select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'org-logos'")"
chk "RLS on, anon has no grants" "^t\|0$" "$($P -c "select relrowsecurity, (select count(*) from information_schema.role_table_grants where table_name = 'org_branding' and grantee = 'anon') from pg_class where oid = 'public.org_branding'::regclass")"
chk "authenticated: select only" "^SELECT$" "$($P -c "select string_agg(distinct privilege_type, ',') from information_schema.role_column_grants where table_name = 'org_branding' and grantee = 'authenticated'")"

# Uploads: only the company's own admins, only into their folder, only safe names.
chk "D admin uploads to D" "uploaded" "$(up 01 "$D/logo-1765800000001.png")"
chk "D admin uploads second logo" "uploaded" "$(up 01 "$D/logo-1765800000002.png")"
chk "D technician cannot upload" "row-level security" "$(up 02 "$D/logo-1765800000003.png")"
chk "E admin cannot upload into D" "row-level security" "$(up 05 "$D/logo-1765800000004.png")"
chk "freelancer cannot upload" "row-level security" "$(up 10 "$D/logo-1765800000005.png")"
chk "SVG name refused" "row-level security" "$(up 01 "$D/logo-1765800000006.svg")"
chk "path traversal name refused" "row-level security" "$(up 01 "$D/../$E/logo-1765800000007.png")"
chk "E admin uploads to E" "uploaded" "$(up 05 "$E/logo-1765800000008.png")"

# Setting branding.
chk "D admin sets D" "^saved$" "$(set_ 01 $D "'#0E7490'" "'Sound you can feel'" "'$D/logo-1765800000001.png'")"
chk "colour stored lowercase" "^#0e7490$" "$($P -c "select primary_color from public.org_branding where org_id = '$D'")"
chk "D technician refused" "Only a company admin" "$(set_ 02 $D "'#000000'" null null)"
chk "E admin refused on D" "Only a company admin" "$(set_ 05 $D "'#000000'" null null)"
chk "freelancer refused" "Only a company admin" "$(set_ 10 $D "'#000000'" null null)"
chk "E admin cannot point D at E's logo (own org)" "Upload the logo again" "$(set_ 05 $E null null "'$D/logo-1765800000001.png'")"
chk "E admin cannot use a path outside E" "Upload the logo again" "$(set_ 05 $E null null "'$D/logo-1765800000002.png'")"
chk "logo that was never uploaded refused" "Upload the logo again" "$(set_ 01 $D null null "'$D/logo-1765800000099.png'")"
chk "bad colour refused" "Pick a color" "$(set_ 01 $D "'red'" null null)"
chk "markup in slogan refused" "Slogan" "$(set_ 01 $D null "'<script>x</script>'" null)"
chk "direct insert refused" "permission denied" "$($AS $DB "$(u 05)" "insert into public.org_branding (org_id, primary_color) values ('$E', '#000000') returning 1")"
chk "direct update affects nothing" "permission denied|^$" "$($AS $DB "$(u 01)" "update public.org_branding set primary_color = '#000000' where org_id = '$D' returning 1")"
chk "E admin sets E" "^saved$" "$(set_ 05 $E "'#be185d'" null "'$E/logo-1765800000008.png'")"

# Reads: each company sees only its own row.
chk "D admin sees D only" "^Test Productions$" "$(see 01)"
chk "D technician sees D only" "^Test Productions$" "$(see 02)"
chk "D labor department sees D only" "^Test Productions$" "$(see 08)"
chk "E admin sees E only" "^Rival Productions$" "$(see 05)"
chk "D member + E admin sees both, nothing else" "^Rival Productions,Test Productions$" "$(see 06)"
chk "planner sees none" "^none$" "$(see 04)"
chk "labor company admin sees none" "^none$" "$(see 09)"
chk "freelancer sees none" "^none$" "$(see 10)"
chk "anon sees nothing" "permission denied" "$(psql -h /tmp -p 5499 -U postgres -At -d $DB -c "set role anon" -c "select count(*) from public.org_branding" 2>&1 | tail -1)"
chk "E admin lists no D logo files" "^0$" "$($AS $DB "$(u 05)" "select count(*) from storage.objects where bucket_id = 'org-logos' and name like '$D/%'")"
chk "freelancer lists no logo files" "^0$" "$($AS $DB "$(u 10)" "select count(*) from storage.objects where bucket_id = 'org-logos'")"
chk "D technician can read D logo files" "^2$" "$($AS $DB "$(u 02)" "select count(*) from storage.objects where bucket_id = 'org-logos' and name like '$D/%'")"

# Deletes: only the company's admins, never the logo in use.
chk "D admin cannot delete the logo in use" "deleted=0" "$(del 01 "$D/logo-1765800000001.png")"
chk "D technician cannot delete" "deleted=0" "$(del 02 "$D/logo-1765800000002.png")"
chk "E admin cannot delete D's unused logo" "deleted=0" "$(del 05 "$D/logo-1765800000002.png")"
chk "D admin deletes D's unused logo" "deleted=1" "$(del 01 "$D/logo-1765800000002.png")"
chk "no update policy: D admin cannot rename a logo" "^$|UPDATE 0" "$($AS $DB "$(u 01)" "update storage.objects set name = '$E/logo-1765800000001.png' where name = '$D/logo-1765800000001.png' returning name")"
chk "clearing the logo keeps colour" "^\|#0e7490$" "$(set_ 01 $D "'#0e7490'" null null true >/dev/null; $P -c "select coalesce(logo_path, ''), primary_color from public.org_branding where org_id = '$D'")"
chk "after clearing, the old logo can be deleted" "deleted=1" "$(del 01 "$D/logo-1765800000001.png")"

# A company leaving: branding row goes with it; other companies untouched.
Z=a0000000-0000-4000-8000-0000000000ff
chk "org delete cascades its branding only (3 rows, then 2)" "^3\|2$" "$($P -c "begin" -c "insert into public.orgs (id, name, kind) values ('$Z', 'Temp Co', 'production')" -c "insert into public.org_branding (org_id, primary_color, updated_by) values ('$Z', '#111111', '$(u 01)')" -c "select count(*) from public.org_branding" -c "delete from public.orgs where id = '$Z'" -c "select count(*) from public.org_branding" -c "rollback" | grep -E '^[0-9]+$' | paste -sd'|')"

# Rollback draft: removes everything, refuses a second time, accounts untouched.
chk "rollback applies" "^COMMIT$" "$($P -v ON_ERROR_STOP=1 -f $RB 2>&1 | tail -1)"
chk "rollback removed table, function, policies" "^\|\|0$" "$($P -c "select to_regclass('public.org_branding'), to_regprocedure('public.set_org_branding(uuid,text,text,text,boolean)'), (select count(*) from pg_policies where policyname like 'org_logos_%')")"
chk "second rollback refused" "not applied" "$($P -v ON_ERROR_STOP=1 -f $RB 2>&1)"
chk "orgs still unchanged" "^$before$" "$($P -c "select md5(string_agg(t::text, '|' order by t::text)) from (select * from public.orgs) t")"
echo "pass=$pass fail=$fail"
