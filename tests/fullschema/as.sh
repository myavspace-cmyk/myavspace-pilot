#!/bin/sh
# as.sh <db> <user-uuid> <sql>   run SQL as that signed-in user (authenticated role + JWT claims), print one line
psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d "$1" -At -v ON_ERROR_STOP=1 -c "begin" -c "set local role authenticated" \
  -c "set local request.jwt.claims = '{\"sub\":\"$2\",\"role\":\"authenticated\"}'" -c "$3" -c "commit" 2>&1 | grep -vE "^(BEGIN|SET|COMMIT|ROLLBACK)$" | sed 's/^ERROR: */ERROR /' | head -1
