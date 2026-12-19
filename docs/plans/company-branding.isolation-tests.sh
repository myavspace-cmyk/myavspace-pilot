#!/bin/sh
# Company branding D4 revision 2: runtime checks for the migration and rollback drafts, on a THROWAWAY full-schema copy
# only (never the pilot). NOT YET RUN: running it needs separate authorization (isolated runtime evidence).
# Needs the #49 harness database "seeded", tests/fullschema/as.sh (run SQL as a signed-in user) and the logo fixtures.
#   sh company-branding.isolation-tests.sh <db> <migration.sql> <rollback.sql>
# Prints one line per check: PASS/FAIL, what, and what came back. Covers the four findings in #12 7862752114:
# validation on every path, containment after switch-off and departure, serialised saves, and a data-keeping,
# repeatable rollback with re-apply.
DB=$1; MIG=$2; RB=$3; AS=${AS:-/tmp/full/as.sh}; FX=${FX:-tests/unit/fixtures/logos}
P="psql -h /tmp -p 5499 -U postgres -At -d $DB"
u() { printf '00000000-0000-4000-8000-0000000000%s' "$1"; }
D=a0000000-0000-4000-8000-00000000000d; E=a0000000-0000-4000-8000-00000000000e
pass=0; fail=0
chk() { if printf '%s' "$3" | grep -Eq "$2"; then pass=$((pass+1)); echo "PASS $1"; else fail=$((fail+1)); echo "FAIL $1 -> $3"; fi; }
hx() { printf "'\\\\x%s'::bytea" "$(od -An -v -tx1 "$1" | tr -d ' \n')"; }
set_() { $AS $DB "$(u $1)" "select 'saved v' || public.set_org_branding('$2', $3, $4, $5, ${6:-null}, ${7:-false})"; }
logo() { $AS $DB "$(u $1)" "select coalesce((select logo_type || ' v' || logo_version || ' ' || octet_length(logo) from public.get_org_logo('$2')), 'none')"; }
on() { $P -c "update public.org_branding_switch set enabled = $1, changed_at = now() where only_row" >/dev/null; }
before=$($P -c "select md5(string_agg(t::text, '|' order by t::text)) from (select * from public.orgs) t")

# Apply: one transaction, off by default, no client access to the tables.
chk "migration applies in one transaction" "^COMMIT$" "$($P -v ON_ERROR_STOP=1 -f $MIG 2>&1 | tail -1)"
chk "second run refused" "PREFLIGHT: already applied" "$($P -v ON_ERROR_STOP=1 -f $MIG 2>&1)"
chk "off after applying" "^f$" "$($P -c "select enabled from public.org_branding_switch")"
for r in anon authenticated service_role; do
  chk "$r: no table access" "permission denied" "$($P -c "set role $r" -c "select count(*) from public.org_branding" 2>&1 | tail -1)"
  chk "$r: cannot read the switch" "permission denied" "$($P -c "set role $r" -c "select enabled from public.org_branding_switch" 2>&1 | tail -1)"
done
chk "anon cannot call the readers" "permission denied" "$($P -c "set role anon" -c "select * from public.get_org_logo('$D')" 2>&1 | tail -1)"
chk "while off: save refused" "switched off" "$(set_ 01 $D 0 "'#0e7490'" null)"
chk "while off: members read nothing" "^none$" "$(logo 01 $D)"

# Finding 1: every publication path validates.
on true
chk "D admin saves a valid PNG" "^saved v1$" "$(set_ 01 $D 0 "'#0E7490'" "'Sound you can feel'" "$(hx $FX/ok.png)")"
for f in bad-text.png bad-exif.jpg bad-icc.jpg bad-comment.jpg bad-anim.webp bad-trailing.jpg; do
  chk "RPC refuses $f" "not allowed|end right after|unsupported|damaged" "$(set_ 01 $D 1 null null "$(hx $FX/$f)")"
done
chk "RPC refuses SVG" "Upload a PNG, JPEG or WebP" "$(set_ 01 $D 1 null null "'\\x3c7376673e'::bytea")"
for f in ok.jpg ok-progressive.jpg ok-lossy.webp ok-lossless.webp ok-alpha.webp ok-palette.png; do
  chk "database accepts $f" "^(image/png|image/jpeg|image/webp)$" "$($P -c "select public.org_logo_check($(hx $FX/$f))" 2>&1)"
done
chk "direct write by the owner is still validated (check constraint)" "Upload a PNG, JPEG or WebP|violates check" "$($P -c "update public.org_branding set logo = '\\x3c7376673e', logo_type = 'image/png' where org_id = '$D'" 2>&1)"
chk "non-admin refused" "Only a company admin" "$(set_ 02 $D 1 null null)"
chk "other company's admin refused" "Only a company admin" "$(set_ 05 $D 1 null null)"

# Finding 2: reads checked on every call; containment after switch-off and departure.
chk "D technician reads D's logo" "^image/png v1 " "$(logo 02 $D)"
chk "E admin reads nothing of D" "^none$" "$(logo 05 $D)"
chk "freelancer reads nothing" "^none$" "$(logo 10 $D)"
chk "revalidation with the current version sends no bytes" "^t$" "$($AS $DB "$(u 02)" "select logo is null from public.get_org_logo('$D', 1)")"
on false
chk "switched off: the same member reads nothing at once" "^none$" "$(logo 02 $D)"
on true
# The membership is removed and the same person asks again, inside one transaction that is rolled back afterwards.
chk "member who leaves reads nothing on the next request" "^none$" "$($P -c "begin" -c "delete from public.memberships where org_id = '$D' and user_id = '$(u 02)'" \
  -c "select set_config('request.jwt.claims', '{\"sub\":\"$(u 02)\",\"role\":\"authenticated\"}', true)" -c "set local role authenticated" \
  -c "select coalesce((select logo_type from public.get_org_logo('$D')), 'none')" -c "rollback" 2>&1 | grep -E '^(none|image/)')"

# Finding 3: serialised, versioned saves; a stale page is refused; logo versions never reuse.
chk "stale page refused" "Someone else changed the branding" "$(set_ 01 $D 0 null null)"
( $AS $DB "$(u 01)" "select public.set_org_branding('$D', 1, '#111111', null, null, false), pg_sleep(2)" >/tmp/d4race1 2>&1 & )
sleep 0.5
chk "concurrent save from the same page waits, then is refused" "Someone else changed the branding" "$(set_ 01 $D 1 "'#222222'" null)"
sleep 2
chk "first save won" "^#111111 2$" "$($P -c "select primary_color || ' ' || version from public.org_branding where org_id = '$D'")"
chk "clearing the logo bumps its version" "^saved v3$" "$(set_ 01 $D 2 null null null true)"
chk "a new logo never reuses a version" "^image/png v3$" "$(set_ 01 $D 3 null null "$(hx $FX/ok.png)" >/dev/null; $P -c "select logo_type || ' v' || logo_version from public.org_branding where org_id = '$D'")"
chk "no Storage objects exist for branding" "^0$" "$($P -c "select count(*) from storage.objects where bucket_id = 'org-logos'")"

# Finding 4: rollback keeps data, is repeatable; re-apply restores access with branding off.
rows=$($P -c "select md5(string_agg(t::text, '|' order by org_id)) from public.org_branding t")
chk "rollback applies" "^COMMIT$" "$($P -v ON_ERROR_STOP=1 -f $RB 2>&1 | tail -1)"
chk "rollback switched branding off" "^f$" "$($P -c "select enabled from public.org_branding_switch")"
chk "rollback kept every branding row" "^$rows$" "$($P -c "select md5(string_agg(t::text, '|' order by org_id)) from public.org_branding t")"
chk "after rollback: readers are gone" "does not exist" "$($AS $DB "$(u 01)" "select * from public.get_org_logo('$D')")"
chk "after rollback: no table access" "permission denied" "$($P -c "set role authenticated" -c "select count(*) from public.org_branding" 2>&1 | tail -1)"
chk "second rollback also succeeds" "^COMMIT$" "$($P -v ON_ERROR_STOP=1 -f $RB 2>&1 | tail -1)"
chk "re-apply after rollback" "^COMMIT$" "$($P -v ON_ERROR_STOP=1 -f $MIG 2>&1 | tail -1)"
chk "re-apply kept the data and stays off" "^$rows f$" "$($P -c "select (select md5(string_agg(t::text, '|' order by org_id)) from public.org_branding t) || ' ' || (select enabled from public.org_branding_switch)")"
chk "orgs unchanged throughout" "^$before$" "$($P -c "select md5(string_agg(t::text, '|' order by t::text)) from (select * from public.orgs) t")"
echo "pass=$pass fail=$fail"
