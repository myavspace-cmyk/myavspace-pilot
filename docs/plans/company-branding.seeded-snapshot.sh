#!/bin/sh
# Company branding D4: deterministic, comparable snapshots of the #49 harness database "seeded" (MAVS-V1-D4-HARNESS-003),
# taken before and after an isolation-harness run to show that the run left "seeded" unchanged. Read-only; never the
# pilot. NOT YET RUN: running it needs separate authorization (it is part of a runtime reservation).
#   sh company-branding.seeded-snapshot.sh take before <dir>     # before the scratch copy is made
#   sh company-branding.seeded-snapshot.sh take after  <dir>     # after the harness has finished
#   sh company-branding.seeded-snapshot.sh compare <dir>         # exit 0 UNCHANGED, 1 CHANGED, 2 refused
# Each snapshot is two files, both kept, never overwritten and never deleted by this script:
#   seeded.<label>.dump.sql    pg_dump --no-comments with a FIXED \restrict key (pg_dump 16.10+/17.6+ otherwise writes a
#                              random key on every run, so two dumps of an unchanged database differ); any
#                              \restrict/\unrestrict line is also normalised, so older or newer pg_dump compare equally;
#   seeded.<label>.tables.txt  one line per table: schema.table|row count|md5 of its rows in a fixed order.
# compare reports both, and on any difference writes seeded.diff (unified diffs of both files) beside them.
# Safety: fixed database "seeded" through the local Unix socket /tmp, port 5499, user postgres, no psqlrc; PG*
# variables cleared; every session is read-only (default_transaction_read_only=on).
set -u
LC_ALL=C; export LC_ALL
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGOPTIONS PGSSLMODE \
  PGSSLROOTCERT PGTARGETSESSIONATTRS PGAPPNAME PGCONNECT_TIMEOUT PGARGS PSQLRC
PGCONNECT_TIMEOUT=5; PGOPTIONS='-c default_transaction_read_only=on'; export PGCONNECT_TIMEOUT PGOPTIONS
KEY=mavsd4seededsnapshot
refuse() { echo "REFUSED: $1" >&2; exit 2; }
dir_ok() { [ -d "$1" ] && [ ! -L "$1" ] || refuse "not a directory (or a symlink): $1"; }

take() {
  label=$1; out=$2; dir_ok "$out"
  case "$label" in before|after) ;; *) refuse "label must be before or after, got: $label" ;; esac
  d="$out/seeded.$label.dump.sql"; t="$out/seeded.$label.tables.txt"
  [ -e "$d" ] || [ -e "$t" ] && refuse "a $label snapshot already exists in $out (kept; not overwritten)"
  pg_dump -h /tmp -p 5499 -U postgres -d seeded --no-comments --restrict-key="$KEY" > "$d.part" 2> "$out/seeded.$label.err" \
    || refuse "pg_dump failed (see $out/seeded.$label.err)"
  sed -e "s/^\\\\restrict .*/\\\\restrict (normalised)/" -e "s/^\\\\unrestrict .*/\\\\unrestrict (normalised)/" "$d.part" > "$d" \
    && rm -f "$d.part"
  psql -X -h /tmp -p 5499 -U postgres -d seeded -At -v ON_ERROR_STOP=1 > "$t" 2>> "$out/seeded.$label.err" <<'SQL' \
    || refuse "table fingerprint failed (see $out/seeded.$label.err)"
select format('select %L || ''|'' || count(*) || ''|'' || coalesce(md5(string_agg(t::text, E''\n'' order by t::text)), ''empty'') from %I.%I t',
              n.nspname || '.' || c.relname, n.nspname, c.relname)
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg_toast%'
order by n.nspname, c.relname
\gexec
SQL
  [ -s "$t" ] || refuse "empty table fingerprint"
  echo "SNAPSHOT $label: dump $(sha256sum < "$d" | cut -c1-64), tables $(sha256sum < "$t" | cut -c1-64) ($(wc -l < "$t" | tr -d ' ') tables)"
}

compare() {
  out=$1; dir_ok "$out"
  for l in before after; do for k in dump.sql tables.txt; do [ -f "$out/seeded.$l.$k" ] || refuse "missing seeded.$l.$k in $out"; done; done
  changed=0
  for k in dump.sql tables.txt; do
    a=$(sha256sum < "$out/seeded.before.$k" | cut -c1-64); b=$(sha256sum < "$out/seeded.after.$k" | cut -c1-64)
    if [ "$a" = "$b" ]; then echo "SAME    $k $a"; else echo "DIFFERS $k before $a after $b"; changed=1; fi
  done
  if [ "$changed" = 0 ]; then echo "SEEDED: UNCHANGED"; exit 0; fi
  [ -e "$out/seeded.diff" ] && refuse "seeded.diff already exists in $out (kept; not overwritten)"
  { diff -u "$out/seeded.before.tables.txt" "$out/seeded.after.tables.txt"; diff -u "$out/seeded.before.dump.sql" "$out/seeded.after.dump.sql"; } > "$out/seeded.diff"
  echo "SEEDED: CHANGED (both snapshots kept; differences in $out/seeded.diff)"; exit 1
}

case "${1:-}" in
  take) [ $# -eq 3 ] || refuse "usage: take before|after <dir>"; take "$2" "$3" ;;
  compare) [ $# -eq 2 ] || refuse "usage: compare <dir>"; compare "$2" ;;
  *) refuse "usage: take before|after <dir> | compare <dir>" ;;
esac
