#!/usr/bin/env bash
# Disposable fixture database only.
set -euo pipefail
: "${LOCAL_DATABASE_URL:?Set LOCAL_DATABASE_URL to the disposable test database}"
user=00000000-0000-4000-8000-000000000001
request="begin; select set_config('request.jwt.claim.sub', '$user', true);
select public.ai_usage_reserve('text', 0)->>'status' from generate_series(1,15);
select pg_sleep(0.2); commit;"
psql "$LOCAL_DATABASE_URL" -X -v ON_ERROR_STOP=1 -q -c "$request" >/dev/null &
first=$!
psql "$LOCAL_DATABASE_URL" -X -v ON_ERROR_STOP=1 -q -c "$request" >/dev/null &
second=$!
wait "$first"
wait "$second"
psql "$LOCAL_DATABASE_URL" -X -v ON_ERROR_STOP=1 -q -c "
do \$\$ begin
  if (select sum(messages) from public.ai_usage_monthly where user_id = '$user') is distinct from 20
    then raise exception 'Concurrent reservations exceeded or missed the limit'; end if;
end \$\$;"
