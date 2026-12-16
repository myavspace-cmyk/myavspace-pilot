#!/bin/sh
# apply-sequence.sh hold|apply <sequence file>
#   hold : move the listed supabase/migrations files aside (they are not in production yet), so `supabase start`
#          builds exactly production's schema and the parity check can compare it.
#   apply: apply every listed step to the throwaway stack ($INT_DB_URL, loopback only), in order, each as ONE
#          transaction with ON_ERROR_STOP. "a + b" lines are concatenated into one transaction (stage 1 and its mapping).
# Refuses any non-loopback database URL.
set -eu
MODE=$1; SEQ=$2; HOLD=${RUNNER_TEMP:-/tmp}/v1-held
grep -v '^\s*#' "$SEQ" | grep -v '^\s*$' > "$HOLD.list"
case "$MODE" in
  hold)
    mkdir -p "$HOLD"
    while read -r line; do for f in $(echo "$line" | tr '+' ' '); do case "$f" in supabase/migrations/*) mv "$f" "$HOLD/"; echo "held $f";; esac; done; done < "$HOLD.list" ;;
  apply)
    case "${INT_DB_URL:-}" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "Refusing: INT_DB_URL is not loopback"; exit 1;; esac
    while read -r line; do
      : > "$HOLD.sql"
      for f in $(echo "$line" | tr '+' ' '); do src=$f; case "$f" in supabase/migrations/*) src="$HOLD/$(basename "$f")";; esac; cat "$src" >> "$HOLD.sql"; echo >> "$HOLD.sql"; done
      # Files that open their own transaction (begin; ... commit;) run as written; others get --single-transaction.
      if grep -qix 'begin;' "$HOLD.sql"; then psql "$INT_DB_URL" -v ON_ERROR_STOP=1 -q -f "$HOLD.sql" >/dev/null
      else psql "$INT_DB_URL" -v ON_ERROR_STOP=1 --single-transaction -q -f "$HOLD.sql" >/dev/null; fi
      echo "applied: $line"
    done < "$HOLD.list" ;;
  *) echo "usage: apply-sequence.sh hold|apply <sequence file>"; exit 2 ;;
esac
