#!/bin/sh
# Company branding D4 revision 3: runtime checks for the migration and rollback drafts, on a DISPOSABLE full-schema copy
# only (never the pilot). NOT YET RUN: running it needs separate authorization (isolated runtime evidence).
#   sh company-branding.isolation-tests.sh <mavs_d4_scratch_name> <company-branding.migration-draft.sql> <company-branding.rollback-draft.sql>
# The copy is made from the #49 harness database "seeded" on the local harness server and marked as disposable:
#   createdb -h /tmp -p 5499 -U postgres -T seeded mavs_d4_scratch_01
#   psql -h /tmp -p 5499 -U postgres -d mavs_d4_scratch_01 -c "comment on database mavs_d4_scratch_01 is 'mavs:disposable:d4'"
# Safety (MAVS-V1-D4-HARNESS-001):
#  * before any connection: the target must be a plain name mavs_d4_scratch_<a-z 0-9 _, 1-32> (no connection strings,
#    URIs, hosts, spaces or quotes) and the two files must be the D4 revision 3 drafts; anything else exits 2 and
#    nothing is run;
#  * the drafts must be byte-for-byte the approved ones (SHA-256 pins below, MAVS-V1-D4-HARNESS-002). They are copied
#    into a private directory, the copies are hashed again, and only the copies are ever executed, so replacing a file
#    after the check changes nothing. The directory is removed on every exit. A SQL change needs a reviewed re-pin;
#  * every connection goes through q(): the local Unix socket /tmp, port 5499, user postgres, that database name,
#    no psqlrc; PG* variables (PGHOSTADDR, PGSERVICE, ...), PGARGS, AS and FX are cleared and not used;
#  * the first SQL is a read-only identity check (current database, Unix-socket server, the 'mavs:disposable:d4'
#    marker, D4 not yet applied, the harness fixture company present); if any part fails it exits 3 before any write.
# Result: one line per check, then "RESULT: PASS|FAIL pass=.. fail=.. expected=..". Exit 0 only when all EXPECTED checks
# pass; 1 if any failed or any is missing; 4 if interrupted.
# Booleans (MAVS-V1-D4-HARNESS-003): a boolean joined to text with || reads 'true'/'false', not psql's t/f display, so
# compound checks compare in SQL and expect 'yes' (anything else prints 'no: <values>'). Retained data and switch-off
# after re-apply are separate checks. The #49 "seeded" database is snapshotted before and after with
# company-branding.seeded-snapshot.sh, outside this harness.
set -u
LC_ALL=C; export LC_ALL
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGOPTIONS PGSSLMODE \
  PGSSLROOTCERT PGTARGETSESSIONATTRS PGAPPNAME PGCONNECT_TIMEOUT PGARGS AS FX PSQLRC
PGCONNECT_TIMEOUT=5; export PGCONNECT_TIMEOUT
EXPECTED=59
# The approved drafts (#87 @ fa5b6a7; unchanged since 0336eea). tests/unit/company-branding.harness.test.mjs keeps these
# equal to the committed files.
MIG_SHA256=5339ee46b7c11398f59536858e7884cfc6ab6b0775b14212aef9930f7c29af01
RB_SHA256=3f575394348e79e0e6a6dc7468553f37173a374c8463813202148ea28d3b92e1
pass=0; fail=0; RACE=; TMP=; WORK=

refuse() { echo "REFUSED: $1 (nothing was run)" >&2; exit 2; }
[ $# -eq 3 ] || refuse "usage: $0 <mavs_d4_scratch_name> <migration-draft.sql> <rollback-draft.sql>"
DB=$1; MIG=$2; RB=$3
case "$DB" in mavs_d4_scratch_*) ;; *) refuse "the target must be a disposable database named mavs_d4_scratch_<name>" ;; esac
rest=${DB#mavs_d4_scratch_}
[ -n "$rest" ] && [ ${#rest} -le 32 ] || refuse "the target name is empty or too long"
case "$rest" in *[!a-z0-9_]*) refuse "the target name may only use a-z, 0-9 and _" ;; esac
if command -v sha256sum >/dev/null 2>&1; then sha() { sha256sum < "$1" | cut -c1-64; }
elif command -v shasum >/dev/null 2>&1; then sha() { shasum -a 256 < "$1" | cut -c1-64; }
else refuse "no SHA-256 tool (sha256sum or shasum) to verify the drafts"; fi
approved() {   # <path> <expected name> <pinned sha256>
  [ -f "$1" ] && [ ! -L "$1" ] && [ "$(basename -- "$1")" = "$2" ] || refuse "expected the file $2, got: $1"
  grep -q "D4 revision 3" "$1" || refuse "$1 is not the D4 revision 3 draft"
  got=$(sha "$1"); [ "$got" = "$3" ] || refuse "$1 is not the approved D4 revision 3 draft (sha256 $got, expected $3)"
}
approved "$MIG" company-branding.migration-draft.sql "$MIG_SHA256"
approved "$RB" company-branding.rollback-draft.sql "$RB_SHA256"
ROOT=$(cd "$(dirname -- "$0")/../.." && pwd); FX="$ROOT/tests/unit/fixtures/logos"
[ -f "$FX/ok.png" ] || refuse "fixtures not found under $FX"
# Private verified copies: only these are ever executed.
trap 'if [ -n "$WORK" ]; then rm -rf "$WORK"; fi' EXIT
WORK=$(umask 077 && mktemp -d) && [ -d "$WORK" ] || refuse "could not create a private directory"
cp -- "$MIG" "$WORK/migration.sql" && cp -- "$RB" "$WORK/rollback.sql" || refuse "could not copy the drafts"
[ "$(sha "$WORK/migration.sql")" = "$MIG_SHA256" ] && [ "$(sha "$WORK/rollback.sql")" = "$RB_SHA256" ] || refuse "the private copies do not match the approved drafts"
MIG=$WORK/migration.sql; RB=$WORK/rollback.sql
echo "target $DB (socket /tmp, port 5499); harness sha256 $(sha "$0"); verified copies: migration $(sha "$MIG"), rollback $(sha "$RB")"

# The only way to the database.
q() { psql -X -h /tmp -p 5499 -U postgres -d "$DB" -At "$@"; }
# SQL as a signed-in user (authenticated role + JWT claims), first line of output.
as_() { q -v ON_ERROR_STOP=1 -c "begin" -c "set local role authenticated" \
  -c "set local request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\"}'" -c "$2" -c "commit" 2>&1 \
  | grep -vE "^(BEGIN|SET|COMMIT|ROLLBACK)$" | sed 's/^ERROR: */ERROR /' | head -1; }

finish() {
  echo "RESULT: $([ "$fail" -eq 0 ] && [ "$pass" -eq "$EXPECTED" ] && echo PASS || echo FAIL) pass=$pass fail=$fail expected=$EXPECTED"
  [ $((pass + fail)) -eq "$EXPECTED" ] || echo "MISSING: $((EXPECTED - pass - fail)) check(s) did not run"
  [ "$fail" -eq 0 ] && [ "$pass" -eq "$EXPECTED" ]
}
aborted() {
  [ -n "$RACE" ] && kill "$RACE" 2>/dev/null
  [ -n "$TMP" ] && rm -f "$TMP"
  echo "ABORTED: interrupted after pass=$pass fail=$fail expected=$EXPECTED"
  exit 4
}
trap aborted HUP INT TERM

D=a0000000-0000-4000-8000-00000000000d
u() { printf '00000000-0000-4000-8000-0000000000%s' "$1"; }
chk() { if printf '%s' "$3" | grep -Eq "$2"; then pass=$((pass+1)); echo "PASS $1"; else fail=$((fail+1)); echo "FAIL $1 -> $3"; fi; }
px() { printf "decode(repeat('%s', %s), 'hex')" "${3:-1f6febff}" "$(( $1 * $2 ))"; }          # w h [rgba hex]: w*h pixels
fil() { printf "'\\\\x%s'::bytea" "$(od -An -v -tx1 "$1" | tr -d ' \n')"; }
# set_ <user> <expected version> <rgba> <width> <height> [clear]
set_() { as_ "$(u $1)" "select 'saved v' || public.set_org_branding('$D', $2, '#0e7490', 'Sound you can feel', $3, $4, $5, ${6:-false})"; }
logo() { as_ "$(u $1)" "select coalesce((select logo_width || 'x' || logo_height || ' v' || logo_version from public.get_org_logo('$D')), 'none')"; }
on() { q -c "update public.org_branding_switch set enabled = $1, changed_at = now() where only_row" >/dev/null; }

# Identity (read only, before any write): database | Unix socket | disposable marker | D4 not applied | fixture company
id=$(q -v ON_ERROR_STOP=1 -c "begin read only" -c "select (current_database() = '$DB') || '|' || (inet_server_addr() is null) || '|' ||
  (coalesce(shobj_description((select oid from pg_database where datname = current_database()), 'pg_database'), '') = 'mavs:disposable:d4') || '|' ||
  (to_regclass('public.org_branding') is null and to_regclass('public.org_branding_switch') is null) || '|' ||
  exists (select 1 from public.orgs where id = '$D')" -c "rollback" 2>&1)
if [ "$(printf '%s\n' "$id" | sed -n 2p)" != "true|true|true|true|true" ] || [ "$(printf '%s\n' "$id" | wc -l | tr -d ' ')" != 3 ]; then
  echo "NOT DISPOSABLE: identity check (database|socket|marker|D4 absent|fixture) returned: $(printf '%s' "$id" | tr '\n' ' ')" >&2
  exit 3
fi
before=$(q -c "select md5(string_agg(t::text, '|' order by t::text)) from (select * from public.orgs) t")

chk "migration applies in one transaction" "^COMMIT$" "$(q -v ON_ERROR_STOP=1 -f "$MIG" 2>&1 | tail -1)"
chk "second run refused" "PREFLIGHT: already applied" "$(q -v ON_ERROR_STOP=1 -f "$MIG" 2>&1)"
chk "off after applying" "^f$" "$(q -c "select enabled from public.org_branding_switch")"
chk "exactly one branding writer, no file validator" "^1$" "$(q -c "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('set_org_branding', 'org_logo_check')")"
for r in anon authenticated service_role; do
  chk "$r: no table access" "permission denied" "$(q -c "set role $r" -c "select count(*) from public.org_branding" 2>&1 | tail -1)"
  chk "$r: cannot read the switch" "permission denied" "$(q -c "set role $r" -c "select enabled from public.org_branding_switch" 2>&1 | tail -1)"
done
chk "anon cannot call the readers" "permission denied" "$(q -c "set role anon" -c "select * from public.get_org_logo('$D')" 2>&1 | tail -1)"
chk "while off: save refused" "switched off" "$(set_ 01 0 null null null)"
chk "while off: members read nothing" "^none$" "$(logo 01)"

# Stored pixel form, direct RPC: only complete, exact pixel arrays are accepted.
on true
chk "D admin saves 34x34 pixels" "^saved v1$" "$(set_ 01 0 "$(px 34 34)" 34 34)"
chk "256x256 accepted" "^saved v2$" "$(set_ 01 1 "$(px 256 256)" 256 256)"
for c in "$(px 2 2)#2#2#short by one byte" "$(px 2 2)||'\\x00'::bytea#2#2#one byte long" "$(px 1 1)#0#1#width 0" \
         "$(px 257 1)#257#1#width 257" "$(px 1 257)#1#257#height 257" "null#2#2#size without pixels" \
         "$(px 2 2)#null#2#pixels without width" "$(px 2 2)#2#null#pixels without height" "''::bytea#1#1#empty pixels" \
         "$(fil "$FX/ok.png")#64#40#a PNG file as pixels"; do
  rgba=${c%%#*}; rest=${c#*#}; w=${rest%%#*}; rest=${rest#*#}; h=${rest%%#*}; why=${rest#*#}
  [ "$why" = "short by one byte" ] && rgba="substring($rgba from 2)"
  chk "direct RPC refuses $why" "exactly width x height x 4 bytes" "$(set_ 01 2 "$rgba" $w $h)"
done
chk "huge size refused cleanly, no overflow" "exactly width x height x 4 bytes" "$(set_ 01 2 "$(px 1 1)" 2147483647 2147483647)"
chk "clear and send at once refused" "not both" "$(set_ 01 2 "$(px 1 1)" 1 1 true)"
# Stored pixel form, direct table writes by the owner (bypassing the function): the constraint, NULL-safe.
for c in "logo_rgba = null, logo_width = 2, logo_height = 2#partial NULL" "logo_rgba = $(px 2 2), logo_width = null, logo_height = null#bytes without size" \
         "logo_rgba = $(px 2 2), logo_width = 2, logo_height = 3#wrong length" "logo_rgba = $(px 300 1), logo_width = 300, logo_height = 1#300 wide"; do
  chk "constraint refuses direct write: ${c##*#}" "org_branding_logo_pixels" "$(q -c "update public.org_branding set ${c%#*} where org_id = '$D'" 2>&1)"
done
chk "non-admin refused" "Only a company admin" "$(set_ 02 2 null null null)"
chk "other company's admin refused" "Only a company admin" "$(set_ 05 2 null null null)"

# Tenant isolation and revocation.
chk "D technician reads D's logo" "^256x256 v2$" "$(logo 02)"
chk "E admin reads nothing of D" "^none$" "$(logo 05)"
chk "freelancer reads nothing" "^none$" "$(logo 10)"
chk "revalidation with the current version sends no pixels" "^t$" "$(as_ "$(u 02)" "select logo_rgba is null from public.get_org_logo('$D', 2)")"
chk "settings carry no pixels" "^yes$" "$(as_ "$(u 02)" "select case when has_logo is true and logo_version = 2 then 'yes' else 'no: has_logo ' || coalesce(has_logo::text, 'null') || ' v' || coalesce(logo_version::text, 'null') end from public.get_org_branding('$D')")"
on false
chk "switched off: the same member reads nothing at once" "^none$" "$(logo 02)"
on true
# The membership is removed and the same person asks again, inside one transaction that is rolled back afterwards.
chk "member who leaves reads nothing on the next request" "^none$" "$(q -c "begin" -c "delete from public.memberships where org_id = '$D' and user_id = '$(u 02)'" \
  -c "set local role authenticated" -c "set local request.jwt.claims = '{\"sub\":\"$(u 02)\",\"role\":\"authenticated\"}'" \
  -c "select coalesce((select logo_width::text from public.get_org_logo('$D')), 'none')" -c "rollback" 2>&1 | grep -E '^(none|[0-9]+)$')"

# Serialised updates. The first save holds its row lock for 2 s; the second, from the same page, must wait and lose.
chk "stale page refused" "Someone else changed the branding" "$(set_ 01 1 null null null)"
TMP=$(mktemp)
as_ "$(u 01)" "select 'saved v' || public.set_org_branding('$D', 2, '#111111', null, null, null, null, false), pg_sleep(2)" > "$TMP" 2>&1 &
RACE=$!
sleep 1
chk "concurrent save from the same page waits, then is refused" "Someone else changed the branding" "$(set_ 01 2 null null null)"
wait "$RACE"; RACE=
chk "the first save of the race committed" "^saved v3\|?$" "$(cat "$TMP")"
rm -f "$TMP"; TMP=
chk "first save won, logo kept" "^#111111 3 256 v2$" "$(q -c "select primary_color || ' ' || version || ' ' || logo_width || ' v' || logo_version from public.org_branding where org_id = '$D'")"
chk "clearing the logo bumps its version, all three cleared" "^saved v4$" "$(set_ 01 3 null null null true)"
chk "cleared row is consistent" "^yes$" "$(q -c "select case when logo_rgba is null and logo_width is null and logo_height is null and logo_version = 3 then 'yes' else 'no: cleared ' || (logo_rgba is null and logo_width is null and logo_height is null)::text || ' v' || coalesce(logo_version::text, 'null') end from public.org_branding where org_id = '$D'")"
chk "a new logo never reuses a version" "^4x4 v4$" "$(set_ 01 4 "$(px 4 4)" 4 4 >/dev/null; q -c "select logo_width || 'x' || logo_height || ' v' || logo_version from public.org_branding where org_id = '$D'")"
chk "no Storage objects exist for branding" "^0$" "$(q -c "select count(*) from storage.objects where bucket_id = 'org-logos'")"

# Rollback keeps data, is repeatable; re-apply restores access with branding off.
rows=$(q -c "select md5(string_agg(t::text, '|' order by org_id)) from public.org_branding t")
chk "rollback applies" "^COMMIT$" "$(q -v ON_ERROR_STOP=1 -f "$RB" 2>&1 | tail -1)"
chk "rollback switched branding off" "^f$" "$(q -c "select enabled from public.org_branding_switch")"
chk "rollback kept every branding row" "^$rows$" "$(q -c "select md5(string_agg(t::text, '|' order by org_id)) from public.org_branding t")"
chk "after rollback: the pixel constraint is still there" "org_branding_logo_pixels" "$(q -c "update public.org_branding set logo_width = 3 where org_id = '$D'" 2>&1)"
chk "after rollback: readers are gone" "does not exist" "$(as_ "$(u 01)" "select * from public.get_org_logo('$D')")"
chk "after rollback: no table access" "permission denied" "$(q -c "set role authenticated" -c "select count(*) from public.org_branding" 2>&1 | tail -1)"
chk "second rollback also succeeds" "^COMMIT$" "$(q -v ON_ERROR_STOP=1 -f "$RB" 2>&1 | tail -1)"
chk "re-apply after rollback" "^COMMIT$" "$(q -v ON_ERROR_STOP=1 -f "$MIG" 2>&1 | tail -1)"
chk "re-apply kept every branding row" "^yes$" "$(q -c "select case when '$rows' ~ '^[0-9a-f]{32}$' and m = '$rows' then 'yes' else 'no: ' || coalesce(m, 'null') || ' (before: $rows)' end from (select md5(string_agg(t::text, '|' order by org_id)) as m from public.org_branding t) s")"
chk "re-apply leaves branding off" "^yes$" "$(q -c "select case when count(*) = 1 and bool_and(enabled is false) then 'yes' else 'no: ' || count(*) || ' switch row(s), enabled ' || coalesce(string_agg(coalesce(enabled::text, 'null'), ','), 'none') end from public.org_branding_switch")"
chk "orgs unchanged throughout" "^$before$" "$(q -c "select md5(string_agg(t::text, '|' order by t::text)) from (select * from public.orgs) t")"
finish
