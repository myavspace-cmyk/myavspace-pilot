#!/bin/sh
# Company branding D4: deterministic, comparable, FAIL-CLOSED snapshots of the #49 harness database "seeded"
# (MAVS-V1-D4-HARNESS-003, hardened by MAVS-V1-D4-HARNESS-004). They are taken before and after an isolation-harness run
# to show the run left "seeded" unchanged. Read-only; never the pilot. NOT YET RUN: running it needs separate authorization
# (it is part of a runtime reservation).
#   sh company-branding.seeded-snapshot.sh take before <dir>     # before the scratch copy is made
#   sh company-branding.seeded-snapshot.sh take after  <dir>     # after the harness has finished
#   sh company-branding.seeded-snapshot.sh compare <dir>
# Acceptance (MAVS-V1-D4-HARNESS-005): UNCHANGED requires the RAW dumps to be byte-identical (checked cmp and equal
# SHA-256) AND the table fingerprints to be byte-identical. The normalised dump is compared and reported as DIAGNOSTIC
# only: it can never turn a raw difference into UNCHANGED (normalisation rewrites every line starting with \restrict,
# which could hide a real change). Before/after captures use the same pinned pg_dump and fixed key, so an unchanged
# database gives identical raw dumps.
# Exit codes: take 0 = complete snapshot published; compare 0 = SEEDED: UNCHANGED, 1 = SEEDED: CHANGED (diff kept);
# 2 = REFUSED or ERROR (never reported as unchanged or changed); 4 = interrupted.
# A snapshot <label> is four files, never overwritten and never deleted by this script:
#   seeded.<label>.raw.sql     pg_dump exactly as written (comments included; fixed \restrict key, MAVS key below);
#   seeded.<label>.dump.sql    the raw dump with its \restrict/\unrestrict lines normalised: DIAGNOSTIC only, to tell
#                              a key-only difference from a content difference;
#   seeded.<label>.tables.txt  one line per table: schema.table|row count|md5 of its rows in a fixed order;
#   seeded.<label>.complete    written LAST: label, UTC time and the SHA-256 of the other three files.
# Fail-closed rules:
#  * take works in a private staging directory; every command's status is checked. The dump must start with pg_dump's
#    header and end with its "dump complete" trailer. Normalisation may change only the \restrict/\unrestrict lines.
#    The table file must be non-empty and well-formed. Only then are the files moved into place, the marker last.
#    On any failure or interruption nothing stays under the snapshot names: the staging directory, plus anything already
#    moved, is kept as seeded.<label>.FAILED-<time>-<pid> for diagnosis.
#  * compare accepts only complete snapshots: regular, non-symlink, non-empty files, a valid marker whose hashes match.
#    Every hash must succeed and be a full 64-hex digest. Equality needs both a checked byte comparison (cmp) and equal
#    hashes; any disagreement or tool failure is an ERROR. seeded.diff holds the raw, table and normalised diffs.
#  * one take or compare at a time per directory (an atomic mkdir lock); a second attempt is refused. A lock left by a
#    killed run is not removed automatically: an operator must inspect it and remove it.
#  * existing names are refused, including dangling symlinks.
# Safety: fixed database "seeded" through the local Unix socket /tmp, port 5499, user postgres, no psqlrc. PG* variables
# are cleared, and every session is read-only (default_transaction_read_only=on).
set -u
LC_ALL=C; export LC_ALL
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGOPTIONS PGSSLMODE \
  PGSSLROOTCERT PGTARGETSESSIONATTRS PGAPPNAME PGCONNECT_TIMEOUT PGARGS PSQLRC
PGCONNECT_TIMEOUT=5; PGOPTIONS='-c default_transaction_read_only=on'; export PGCONNECT_TIMEOUT PGOPTIONS
KEY=mavsd4seededsnapshot
TRAILER='-- PostgreSQL database dump complete'; HEADER='-- PostgreSQL database dump'
TABLE_LINE='^[^|]+\.[^|]+\|(0\|empty|[1-9][0-9]*\|[0-9a-f]{32})$'
OUT=; LOCK=; STAGE=; LABEL=; PUBLISHED=; DONE=0

refuse() { echo "REFUSED: $1" >&2; exit 2; }
die() { echo "ERROR: $1" >&2; exit 2; }
present() { [ -e "$1" ] || [ -L "$1" ]; }                       # true for any existing name, dangling symlinks included
dir_ok() { [ -d "$1" ] && [ ! -L "$1" ] || refuse "not a directory (or a symlink): $1"; }
file_ok() { [ -f "$1" ] && [ ! -L "$1" ] && [ -s "$1" ] || refuse "not a complete snapshot file (missing, empty, symlink or not a regular file): $1"; }
# hash <file>: sets H to the file's SHA-256, or stops with an ERROR (failed or missing tool, malformed output)
hash() {
  H=$(sha256sum < "$1") || die "sha256sum failed for $1"
  H=${H%%[!0-9a-f]*}
  [ ${#H} -eq 64 ] || die "sha256sum gave no valid digest for $1"
}
# same <a> <b>: sets SAME=yes/no from a checked cmp and checked hashes, which must agree
same() {
  cmp -s "$1" "$2"; c=$?
  hash "$1"; ha=$H; hash "$2"; hb=$H
  case $c in
    0) [ "$ha" = "$hb" ] || die "cmp says equal but hashes differ: $1 $2"; SAME=yes ;;
    1) [ "$ha" != "$hb" ] || die "cmp says different but hashes are equal: $1 $2"; SAME=no ;;
    *) die "cmp failed ($c): $1 $2" ;;
  esac
}
# dump_ok <file>: pg_dump's header first and its trailer last; after the trailer only "--", blank lines and \unrestrict
dump_ok() {
  n=$(grep -c -x -e "$TRAILER" "$1"); [ "$n" = 1 ] || refuse "dump has $n \"dump complete\" trailer lines (need exactly 1): $1"
  first=$(grep -v -x -e '--' -e '' "$1" | head -n 1); [ "$first" = "$HEADER" ] || refuse "dump does not start with pg_dump's header: $1"
  last=$(grep -v -x -e '--' -e '' -e '\\unrestrict .*' "$1" | tail -n 1); [ "$last" = "$TRAILER" ] || refuse "dump does not end with pg_dump's trailer (truncated or appended?): $1"
}
tables_ok() {
  file_ok "$1"
  bad=$(grep -E -c -v -e "$TABLE_LINE" "$1"); st=$?
  [ "$st" -le 1 ] || die "could not read the table fingerprint: $1"
  [ "$bad" = 0 ] || refuse "table fingerprint has $bad malformed line(s): $1"
}
lock() {
  OUT=$1; dir_ok "$OUT"
  mkdir "$OUT/.seeded-snapshot.lock" 2>/dev/null || refuse "another take or compare holds $OUT/.seeded-snapshot.lock (a killed run leaves it: inspect, then remove it by hand)"
  LOCK="$OUT/.seeded-snapshot.lock"; echo "$$ $(date -u +%FT%TZ) $*" > "$LOCK/owner" || die "could not write the lock owner"
}
finish() {
  rc=$?
  if [ -n "$STAGE" ] && [ "$DONE" != 1 ]; then
    for f in $PUBLISHED; do [ -e "$OUT/$f" ] && mv "$OUT/$f" "$STAGE/${f#seeded.$LABEL.}"; done
    kept="$OUT/seeded.$LABEL.FAILED-$(date -u +%Y%m%dT%H%M%SZ)-$$"
    if mv "$STAGE" "$kept" 2>/dev/null; then echo "INCOMPLETE: nothing published as seeded.$LABEL; evidence kept in $kept" >&2
    else echo "INCOMPLETE: nothing published as seeded.$LABEL; evidence left in $STAGE" >&2; fi
    [ "$rc" = 0 ] && rc=2
  fi
  if [ -n "$LOCK" ]; then rm -f "$LOCK/owner"; rmdir "$LOCK" 2>/dev/null; fi
  exit "$rc"
}
trap finish EXIT
trap 'echo "INTERRUPTED" >&2; exit 4' HUP INT TERM

take() {
  LABEL=$1
  case "$LABEL" in before|after) ;; *) refuse "label must be before or after, got: $LABEL" ;; esac
  lock "$2" take "$LABEL"
  for k in raw.sql dump.sql tables.txt complete; do present "$OUT/seeded.$LABEL.$k" && refuse "seeded.$LABEL.$k already exists in $OUT (kept; not overwritten)"; done
  STAGE=$(mktemp -d "$OUT/.staging-$LABEL-XXXXXX") && [ -d "$STAGE" ] || die "could not create a staging directory"
  pg_dump -h /tmp -p 5499 -U postgres -d seeded --restrict-key="$KEY" > "$STAGE/raw.sql" 2> "$STAGE/pg_dump.err" \
    || die "pg_dump failed (see $STAGE/pg_dump.err)"
  file_ok "$STAGE/raw.sql"; dump_ok "$STAGE/raw.sql"
  sed -e 's/^\\restrict .*/\\restrict (normalised)/' -e 's/^\\unrestrict .*/\\unrestrict (normalised)/' "$STAGE/raw.sql" > "$STAGE/dump.sql" \
    || die "normalisation (sed) failed"
  file_ok "$STAGE/dump.sql"; dump_ok "$STAGE/dump.sql"
  a=$(wc -l < "$STAGE/raw.sql") && b=$(wc -l < "$STAGE/dump.sql") || die "could not count lines"
  [ "$a" = "$b" ] || refuse "normalisation changed the line count ($a -> $b)"
  grep -v -e '^\\restrict ' -e '^\\unrestrict ' "$STAGE/raw.sql" > "$STAGE/.raw.rest"; [ $? -le 1 ] || die "grep failed"
  grep -v -e '^\\restrict ' -e '^\\unrestrict ' "$STAGE/dump.sql" > "$STAGE/.dump.rest"; [ $? -le 1 ] || die "grep failed"
  same "$STAGE/.raw.rest" "$STAGE/.dump.rest"; [ "$SAME" = yes ] || refuse "normalisation changed lines other than \\restrict/\\unrestrict"
  rm -f "$STAGE/.raw.rest" "$STAGE/.dump.rest"
  psql -X -h /tmp -p 5499 -U postgres -d seeded -At -v ON_ERROR_STOP=1 > "$STAGE/tables.txt" 2> "$STAGE/psql.err" <<'SQL' \
    || die "table fingerprint failed (see $STAGE/psql.err)"
select format('select %L || ''|'' || count(*) || ''|'' || coalesce(md5(string_agg(t::text, E''\n'' order by t::text)), ''empty'') from %I.%I t',
              n.nspname || '.' || c.relname, n.nspname, c.relname)
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg_toast%'
order by n.nspname, c.relname
\gexec
SQL
  tables_ok "$STAGE/tables.txt"
  hash "$STAGE/raw.sql"; hr=$H; hash "$STAGE/dump.sql"; hd=$H; hash "$STAGE/tables.txt"; ht=$H
  printf 'label %s\ntime %s\nraw %s\ndump %s\ntables %s\n' "$LABEL" "$(date -u +%FT%TZ)" "$hr" "$hd" "$ht" > "$STAGE/complete" \
    && [ -s "$STAGE/complete" ] || die "could not write the completion marker"
  for k in raw.sql dump.sql tables.txt complete; do                        # the marker is moved last
    PUBLISHED="$PUBLISHED seeded.$LABEL.$k"                               # recorded first: an interrupt during the
    mv "$STAGE/$k" "$OUT/seeded.$LABEL.$k" || die "could not publish seeded.$LABEL.$k"   # move still takes it back
  done
  DONE=1
  rm -f "$STAGE/pg_dump.err" "$STAGE/psql.err"; rmdir "$STAGE" 2>/dev/null; STAGE=
  echo "SNAPSHOT $LABEL: raw $hr, dump $hd, tables $ht ($(wc -l < "$OUT/seeded.$LABEL.tables.txt" | tr -d ' ') tables)"
}

# check <label>: every file complete and matching its marker
check() {
  l=$1
  for k in raw.sql dump.sql tables.txt complete; do file_ok "$OUT/seeded.$l.$k"; done
  m="$OUT/seeded.$l.complete"
  [ "$(wc -l < "$m" | tr -d ' ')" = 5 ] && [ "$(sed -n 1p "$m")" = "label $l" ] || refuse "malformed completion marker: $m"
  for k in raw dump tables; do
    want=$(sed -n "s/^$k \([0-9a-f]\{64\}\)\$/\1/p" "$m")
    [ ${#want} -eq 64 ] || refuse "completion marker has no valid $k hash: $m"
    case $k in raw|dump) f="$OUT/seeded.$l.$k.sql" ;; tables) f="$OUT/seeded.$l.tables.txt" ;; esac
    hash "$f"; [ "$H" = "$want" ] || refuse "$f does not match its completion marker (changed after capture?)"
  done
  dump_ok "$OUT/seeded.$l.raw.sql"; dump_ok "$OUT/seeded.$l.dump.sql"; tables_ok "$OUT/seeded.$l.tables.txt"
}

compare() {
  lock "$1" compare
  check before; check after
  changed=0
  for k in raw.sql tables.txt; do                       # the acceptance gate: exact raw dumps and table fingerprints
    same "$OUT/seeded.before.$k" "$OUT/seeded.after.$k"
    hash "$OUT/seeded.before.$k"; a=$H; hash "$OUT/seeded.after.$k"; b=$H
    if [ "$SAME" = yes ]; then echo "SAME    $k $a"; else echo "DIFFERS $k before $a after $b"; changed=1; fi
  done
  same "$OUT/seeded.before.dump.sql" "$OUT/seeded.after.dump.sql"   # diagnostic only: never changes the result
  if [ "$SAME" = yes ]; then echo "DIAGNOSTIC dump.sql SAME (normalised; not an acceptance criterion)"
  else echo "DIAGNOSTIC dump.sql DIFFERS (normalised; not an acceptance criterion)"; fi
  if [ "$changed" = 0 ]; then echo "SEEDED: UNCHANGED"; exit 0; fi
  present "$OUT/seeded.diff" && refuse "seeded.diff already exists in $OUT (kept; not overwritten)"
  present "$OUT/.seeded.diff.part" && refuse ".seeded.diff.part already exists in $OUT"
  diff -u "$OUT/seeded.before.raw.sql" "$OUT/seeded.after.raw.sql" > "$OUT/.seeded.diff.part"; d0=$?
  diff -u "$OUT/seeded.before.tables.txt" "$OUT/seeded.after.tables.txt" >> "$OUT/.seeded.diff.part"; d1=$?
  diff -u "$OUT/seeded.before.dump.sql" "$OUT/seeded.after.dump.sql" >> "$OUT/.seeded.diff.part"; d2=$?
  [ "$d0" -le 1 ] && [ "$d1" -le 1 ] && [ "$d2" -le 1 ] || die "diff failed ($d0/$d1/$d2); partial output left in $OUT/.seeded.diff.part"
  [ -s "$OUT/.seeded.diff.part" ] || die "differences found but the diff is empty"
  mv "$OUT/.seeded.diff.part" "$OUT/seeded.diff" || die "could not publish seeded.diff"
  echo "SEEDED: CHANGED (both snapshots kept; differences in $OUT/seeded.diff)"; exit 1
}

case "${1:-}" in
  take) [ $# -eq 3 ] || refuse "usage: take before|after <dir>"; take "$2" "$3" ;;
  compare) [ $# -eq 2 ] || refuse "usage: compare <dir>"; compare "$2" ;;
  *) refuse "usage: take before|after <dir> | compare <dir>" ;;
esac
