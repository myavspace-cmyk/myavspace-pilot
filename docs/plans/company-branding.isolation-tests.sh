#!/bin/sh
# Company branding D4 revision 3: runtime checks for the migration and rollback drafts, on a THROWAWAY full-schema copy
# only (never the pilot). NOT YET RUN: running it needs separate authorization (isolated runtime evidence).
# Needs the #49 harness database "seeded" and tests/fullschema/as.sh (run SQL as a signed-in user).
#   sh company-branding.isolation-tests.sh <db> <migration.sql> <rollback.sql>
# Prints one line per check: PASS/FAIL, what, and what came back. Covers: the stored pixel form on every write path
# (direct RPC and direct table writes, NULL combinations), no file publication, containment after switch-off and
# departure, serialised saves, and a data-keeping, repeatable rollback with re-apply.
DB=$1; MIG=$2; RB=$3; AS=${AS:-/tmp/full/as.sh}; FX=${FX:-tests/unit/fixtures/logos}
P="psql -h /tmp -p 5499 -U postgres -At -d $DB"
u() { printf '00000000-0000-4000-8000-0000000000%s' "$1"; }
D=a0000000-0000-4000-8000-00000000000d
pass=0; fail=0
chk() { if printf '%s' "$3" | grep -Eq "$2"; then pass=$((pass+1)); echo "PASS $1"; else fail=$((fail+1)); echo "FAIL $1 -> $3"; fi; }
px() { printf "decode(repeat('%s', %s), 'hex')" "${3:-1f6febff}" "$(( $1 * $2 ))"; }          # w h [rgba hex]: w*h pixels
fil() { printf "'\\\\x%s'::bytea" "$(od -An -v -tx1 "$1" | tr -d ' \n')"; }
# set_ <user> <expected version> <rgba> <width> <height> [clear]
set_() { $AS $DB "$(u $1)" "select 'saved v' || public.set_org_branding('$D', $2, '#0e7490', 'Sound you can feel', $3, $4, $5, ${6:-false})"; }
logo() { $AS $DB "$(u $1)" "select coalesce((select logo_width || 'x' || logo_height || ' v' || logo_version from public.get_org_logo('$D')), 'none')"; }
on() { $P -c "update public.org_branding_switch set enabled = $1, changed_at = now() where only_row" >/dev/null; }
before=$($P -c "select md5(string_agg(t::text, '|' order by t::text)) from (select * from public.orgs) t")

chk "migration applies in one transaction" "^COMMIT$" "$($P -v ON_ERROR_STOP=1 -f $MIG 2>&1 | tail -1)"
chk "second run refused" "PREFLIGHT: already applied" "$($P -v ON_ERROR_STOP=1 -f $MIG 2>&1)"
chk "off after applying" "^f$" "$($P -c "select enabled from public.org_branding_switch")"
chk "exactly one branding writer, no file validator" "^1$" "$($P -c "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('set_org_branding', 'org_logo_check')")"
for r in anon authenticated service_role; do
  chk "$r: no table access" "permission denied" "$($P -c "set role $r" -c "select count(*) from public.org_branding" 2>&1 | tail -1)"
  chk "$r: cannot read the switch" "permission denied" "$($P -c "set role $r" -c "select enabled from public.org_branding_switch" 2>&1 | tail -1)"
done
chk "anon cannot call the readers" "permission denied" "$($P -c "set role anon" -c "select * from public.get_org_logo('$D')" 2>&1 | tail -1)"
chk "while off: save refused" "switched off" "$(set_ 01 0 null null null)"
chk "while off: members read nothing" "^none$" "$(logo 01)"

# Stored pixel form, direct RPC: only complete, exact pixel arrays are accepted.
on true
chk "D admin saves 34x34 pixels" "^saved v1$" "$(set_ 01 0 "$(px 34 34)" 34 34)"
chk "256x256 accepted" "^saved v2$" "$(set_ 01 1 "$(px 256 256)" 256 256)"
for c in "$(px 2 2)#2#2#short by one byte" "$(px 2 2)||'\\x00'::bytea#2#2#one byte long" "$(px 1 1)#0#1#width 0" \
         "$(px 257 1)#257#1#width 257" "$(px 1 257)#1#257#height 257" "null#2#2#size without pixels" \
         "$(px 2 2)#null#2#pixels without width" "$(px 2 2)#2#null#pixels without height" "''::bytea#1#1#empty pixels" \
         "$(fil $FX/ok.png)#64#40#a PNG file as pixels"; do
  rgba=${c%%#*}; rest=${c#*#}; w=${rest%%#*}; rest=${rest#*#}; h=${rest%%#*}; why=${rest#*#}
  [ "$why" = "short by one byte" ] && rgba="substring($rgba from 2)"
  chk "direct RPC refuses $why" "exactly width x height x 4 bytes" "$(set_ 01 2 "$rgba" $w $h)"
done
chk "huge size refused cleanly, no overflow" "exactly width x height x 4 bytes" "$(set_ 01 2 "$(px 1 1)" 2147483647 2147483647)"
chk "clear and send at once refused" "not both" "$(set_ 01 2 "$(px 1 1)" 1 1 true)"
# Stored pixel form, direct table writes by the owner (bypassing the function): the constraint, NULL-safe.
for c in "logo_rgba = null, logo_width = 2, logo_height = 2#partial NULL" "logo_rgba = $(px 2 2), logo_width = null, logo_height = null#bytes without size" \
         "logo_rgba = $(px 2 2), logo_width = 2, logo_height = 3#wrong length" "logo_rgba = $(px 300 1), logo_width = 300, logo_height = 1#300 wide"; do
  chk "constraint refuses direct write: ${c##*#}" "org_branding_logo_pixels" "$($P -c "update public.org_branding set ${c%#*} where org_id = '$D'" 2>&1)"
done
chk "non-admin refused" "Only a company admin" "$(set_ 02 2 null null null)"
chk "other company's admin refused" "Only a company admin" "$(set_ 05 2 null null null)"

# Tenant isolation and revocation.
chk "D technician reads D's logo" "^256x256 v2$" "$(logo 02)"
chk "E admin reads nothing of D" "^none$" "$(logo 05)"
chk "freelancer reads nothing" "^none$" "$(logo 10)"
chk "revalidation with the current version sends no pixels" "^t$" "$($AS $DB "$(u 02)" "select logo_rgba is null from public.get_org_logo('$D', 2)")"
chk "settings carry no pixels" "^t 2$" "$($AS $DB "$(u 02)" "select has_logo || ' ' || logo_version from public.get_org_branding('$D')")"
on false
chk "switched off: the same member reads nothing at once" "^none$" "$(logo 02)"
on true
# The membership is removed and the same person asks again, inside one transaction that is rolled back afterwards.
chk "member who leaves reads nothing on the next request" "^none$" "$($P -c "begin" -c "delete from public.memberships where org_id = '$D' and user_id = '$(u 02)'" \
  -c "select set_config('request.jwt.claims', '{\"sub\":\"$(u 02)\",\"role\":\"authenticated\"}', true)" -c "set local role authenticated" \
  -c "select coalesce((select logo_width::text from public.get_org_logo('$D')), 'none')" -c "rollback" 2>&1 | grep -E '^(none|[0-9]+)$')"

# Serialised updates.
chk "stale page refused" "Someone else changed the branding" "$(set_ 01 1 null null null)"
( $AS $DB "$(u 01)" "select public.set_org_branding('$D', 2, '#111111', null, null, null, null, false), pg_sleep(2)" >/tmp/d4race1 2>&1 & )
sleep 0.5
chk "concurrent save from the same page waits, then is refused" "Someone else changed the branding" "$(set_ 01 2 null null null)"
sleep 2
chk "first save won, logo kept" "^#111111 3 256 v2$" "$($P -c "select primary_color || ' ' || version || ' ' || logo_width || ' v' || logo_version from public.org_branding where org_id = '$D'")"
chk "clearing the logo bumps its version, all three cleared" "^saved v4$" "$(set_ 01 3 null null null true)"
chk "cleared row is consistent" "^t v3$" "$($P -c "select (logo_rgba is null and logo_width is null and logo_height is null) || ' v' || logo_version from public.org_branding where org_id = '$D'")"
chk "a new logo never reuses a version" "^4x4 v4$" "$(set_ 01 4 "$(px 4 4)" 4 4 >/dev/null; $P -c "select logo_width || 'x' || logo_height || ' v' || logo_version from public.org_branding where org_id = '$D'")"
chk "no Storage objects exist for branding" "^0$" "$($P -c "select count(*) from storage.objects where bucket_id = 'org-logos'")"

# Rollback keeps data, is repeatable; re-apply restores access with branding off.
rows=$($P -c "select md5(string_agg(t::text, '|' order by org_id)) from public.org_branding t")
chk "rollback applies" "^COMMIT$" "$($P -v ON_ERROR_STOP=1 -f $RB 2>&1 | tail -1)"
chk "rollback switched branding off" "^f$" "$($P -c "select enabled from public.org_branding_switch")"
chk "rollback kept every branding row" "^$rows$" "$($P -c "select md5(string_agg(t::text, '|' order by org_id)) from public.org_branding t")"
chk "after rollback: the pixel constraint is still there" "org_branding_logo_pixels" "$($P -c "update public.org_branding set logo_width = 3 where org_id = '$D'" 2>&1)"
chk "after rollback: readers are gone" "does not exist" "$($AS $DB "$(u 01)" "select * from public.get_org_logo('$D')")"
chk "after rollback: no table access" "permission denied" "$($P -c "set role authenticated" -c "select count(*) from public.org_branding" 2>&1 | tail -1)"
chk "second rollback also succeeds" "^COMMIT$" "$($P -v ON_ERROR_STOP=1 -f $RB 2>&1 | tail -1)"
chk "re-apply after rollback" "^COMMIT$" "$($P -v ON_ERROR_STOP=1 -f $MIG 2>&1 | tail -1)"
chk "re-apply kept the data and stays off" "^$rows f$" "$($P -c "select (select md5(string_agg(t::text, '|' order by org_id)) from public.org_branding t) || ' ' || (select enabled from public.org_branding_switch)")"
chk "orgs unchanged throughout" "^$before$" "$($P -c "select md5(string_agg(t::text, '|' order by t::text)) from (select * from public.orgs) t")"
echo "pass=$pass fail=$fail"
