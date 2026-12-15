#!/bin/sh
DB=$1; A=$(dirname "$0")/as.sh; E1=e0000000-0000-4000-8000-000000000001
printf "%-22s %-6s %-6s %-5s %-5s %-5s %-8s %-6s %-6s %-6s\n" account quotes inv qrev crev qreq activity money tasks notif
for u in "1 prod admin" "2 house tech" "3 house tech 2" "4 planner" "5 rival admin" "6 tech+rival admin" "7 tech+planner" "8 labor dept staff" "9 labor provider" "10 freelancer"; do
  id=$(printf "00000000-0000-4000-8000-%012d" ${u%% *}); n=${u#* }
  r=$($A $DB $id "select (select count(*) from public.quotes where event_id='$E1')||' '||(select count(*) from public.invoices where event_id='$E1')||' '||(select count(*) from public.quote_revisions where event_id='$E1')||' '||(select count(*) from public.change_revisions where event_id='$E1')||' '||(select count(*) from public.quote_requests)||' '||(select count(*) from public.activity where event_id='$E1' and (action like 'quote\_%' or action like 'invoice\_%' or action='change_proposed'))")
  m=$($A $DB $id "select coalesce((select revised_total::text from public.event_money('$E1')),'none')"); case "$m" in ERROR*) m="refused";; esac
  t=$($A $DB $id "select count(*) from public.action_items() where kind in ('quote_fix','change_prep','qr_answer')"); case "$t" in ERROR*) t="err";; esac
  no=$(psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -At -c "select count(*) from public.notifications where user_id='$id' and kind ~ '^(quote_|qr_)'")
  printf "%-22s %s %-6s %-6s %-6s\n" "$n" "$(echo $r | awk '{printf "%-6s %-6s %-5s %-5s %-5s %-8s", $1,$2,$3,$4,$5,$6}')" "$m" "$t" "$no"
done
