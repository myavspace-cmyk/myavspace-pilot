#!/bin/sh
# Apply the repository's migrations in order to the local throwaway full_app database. Usage: apply.sh <repo dir> [db]
REPO=$1; DB=${2:-full_app}; n=0
for f in $(ls "$REPO"/supabase/migrations/*.sql | sort); do
  sed -E 's/^\s*create extension if not exists (pg_cron|pg_net)[^;]*;/-- (local) &/I' "$f" > ${TMPDIR:-/tmp}/fullschema-cur.sql
  if ! psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d "$DB" -q -v ON_ERROR_STOP=1 --single-transaction -f ${TMPDIR:-/tmp}/fullschema-cur.sql > ${TMPDIR:-/tmp}/fullschema-cur.log 2>&1; then
    echo "FAILED at $(basename $f)"; grep -m3 -E "ERROR|LINE" ${TMPDIR:-/tmp}/fullschema-cur.log; exit 1; fi
  n=$((n+1))
done
echo "applied $n migrations"
