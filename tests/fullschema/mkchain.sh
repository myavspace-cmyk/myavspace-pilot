#!/bin/sh
# mkchain.sh <db> <last stage>: fresh copy of 'seeded' with migration 0 and stages 1..N applied, each as one transaction
P="psql ${PGARGS:--h /tmp -p 5499 -U postgres}"; $P -q -c "drop database if exists $1" -c "create database $1 template seeded" || exit 1
$P -d $1 -q -v ON_ERROR_STOP=1 --single-transaction -f ${FIX0:?path to financial-privacy.migration-draft.sql (PR 62)} || exit 1
i=1; while [ $i -le $2 ]; do
  f=$(ls ${STAGES:?path to docs/plans/migration-drafts}/$i-*.sql | grep -v mapping | head -1)
  if [ $i = 1 ]; then cat $(dirname "$0")/local-mapping.sql $f > ${TMPDIR:-/tmp}/fullschema-s.sql; else cp $f ${TMPDIR:-/tmp}/fullschema-s.sql; fi
  $P -d $1 -q -v ON_ERROR_STOP=1 --single-transaction -f ${TMPDIR:-/tmp}/fullschema-s.sql > ${TMPDIR:-/tmp}/fullschema-stage$i.log 2>&1 || { echo "stage $i FAILED"; grep -m3 -E "ERROR|LINE" ${TMPDIR:-/tmp}/fullschema-stage$i.log; exit 1; }
  i=$((i+1)); done; echo "$1: migration 0 + stages 1..$2 applied"
