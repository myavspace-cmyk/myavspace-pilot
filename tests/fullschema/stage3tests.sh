#!/bin/sh
DB=$1; A=$(dirname "$0")/as.sh; P="psql ${PGARGS:--h /tmp -p 5499 -U postgres} -d $DB -At"
ADM=00000000-0000-4000-8000-000000000001; PLN=00000000-0000-4000-8000-000000000004; T=00000000-0000-4000-8000-000000000002; PRV=00000000-0000-4000-8000-000000000009; FR=00000000-0000-4000-8000-000000000010
E1=e0000000-0000-4000-8000-000000000001; E2=e0000000-0000-4000-8000-000000000002; PO=a0000000-0000-4000-8000-00000000000a
inv(){ $A $DB ${4:-$ADM} "select public.save_invoice('$E1', null, '$1', '[{\"label\":\"$1\",\"qty\":1,\"rate\":$2}]', 0, null, '', true, ${3:-null})"; }
ok(){ case "$1" in ERROR*) echo "REFUSED: ${1#ERROR }" | cut -c1-110;; *) echo "ok";; esac; }
billed(){ $P -c "select sum(subtotal) from public.invoices where event_id='$E1' and status in ('sent','paid')"; }
echo "start: approved quote 1000, deposit already sent -> billed $(billed)"
I1=$(inv progress 250); echo "installment 1 (250): $(ok $I1)"; I2=$(inv progress 250); echo "installment 2 (250): $(ok $I2)"
echo "final 250 (would be 1050): $(ok "$(inv final 250)")"
F=$(inv final 200); echo "final 200 (exactly 1000): $(ok $F)"
echo "anything more: $(ok "$(inv progress 1)")"
C=$($P -c "select id from public.change_requests where event_id='$E1'")
echo "planner names approvers (self, limit 20): $(ok "$($A $DB $PLN "select public.set_change_approver('$PO', '$PLN', true, 20)")")"
echo "approve change of 40 over the limit: $(ok "$($A $DB $PLN "select public.respond_change('$C', 1, 'approve', '')")")"
$A $DB $PLN "select public.set_change_approver('$PO', '$PLN', true, null)" >/dev/null
echo "approve after limit lifted: $(ok "$($A $DB $PLN "select public.respond_change('$C', 1, 'approve', '')")")"
echo "invoice the approved change (40): $(ok "$(inv progress 40)")"
echo "credit 100 for installment 1: $(ok "$(inv credit -100 "'$I1'")")"
echo "credit 200 more for installment 1 (300 > 250): $(ok "$(inv credit -200 "'$I1'")")"
echo "positive credit: $(ok "$(inv credit 10 "'$I1'")")"
RQ=$($P -c "select id from public.quotes where event_id='$E2' limit 1"); $A $DB $PLN "select public.approve_quote('$RQ')" >/dev/null
X=$($A $DB 00000000-0000-4000-8000-000000000005 "select public.save_invoice('$E2', null, 'progress', '[{\"label\":\"x\",\"qty\":1,\"rate\":10}]', 0, null, '', true, null)")
echo "credit for another show's invoice: $(ok "$(inv credit -10 "'$X'")")"
echo "re-invoice the credited 100: $(ok "$(inv progress 100)")"
echo "correct a sent invoice: void installment 2: $(ok "$($A $DB $ADM "select public.set_invoice_status('$I2', 'void', 'wrong amount')")") -> reissue 240: $(ok "$(inv progress 240)")"
echo "mark final paid: $(ok "$($A $DB $ADM "select public.set_invoice_status('$F', 'paid', 'wire')")"); void the paid final: $(ok "$($A $DB $ADM "select public.set_invoice_status('$F', 'void', '')")"); credit note on it: $(ok "$(inv credit -50 "'$F'")")"
echo "billed now $(billed) of $($P -c "select public.client_approved_total('$E1')")"
echo "in-house tech sends a credit note: $(ok "$(inv credit -10 "'$I1'" $T)")"
# labor invoices: approved hours for the booked shift, two simultaneous sends
O=$($P -c "select o.id from public.offers o join public.staffing_requests r on r.id=o.request_id where o.event_id='$E1' and o.status='confirmed' and r.labor_org='a0000000-0000-4000-8000-00000000000b' limit 1")
$P -c "insert into public.worked_hours (offer_id, event_id, time_in, time_out, hours, status) values ('$O', '$E1', now() - interval '8 hours', now(), 8, 'approved') on conflict (offer_id) do update set status='approved', hours=8" >/dev/null
$P -c "insert into public.labor_bill_rates (labor_org, position, rate) values ('a0000000-0000-4000-8000-00000000000b','A1',65) on conflict do nothing" >/dev/null 2>&1
L="select public.create_labor_invoice('$E1', 'a0000000-0000-4000-8000-00000000000b', '[{\"offer_id\":\"$O\",\"rate\":65}]', '[]', '', null)"
( $A $DB $PRV "$L" > ${TMPDIR:-/tmp}/fullschema-l1.out & ); $A $DB $PRV "$L" > ${TMPDIR:-/tmp}/fullschema-l2.out; sleep 1
echo "two simultaneous labor-invoice sends: $(cat ${TMPDIR:-/tmp}/fullschema-l1.out | cut -c1-60) | $(cat ${TMPDIR:-/tmp}/fullschema-l2.out | cut -c1-70) -> live invoices for the shift: $($P -c "select count(*) from public.labor_invoice_items where offer_id='$O' and voided_at is null")"
LI=$($P -c "select invoice_id from public.labor_invoice_items where offer_id='$O' and voided_at is null")
echo "void it: $(ok "$($A $DB $PRV "select public.set_labor_invoice('$LI', 'void', '')")") -> re-bill: $(ok "$($A $DB $PRV "$L")")"
$P -c "update public.worked_hours set hours = 9 where offer_id='$O'" >/dev/null
echo "history visible -> planner: $($A $DB $PLN "select string_agg(ledger||':'||kind, ',' order by at) from public.financial_adjustments")"
echo "                -> provider: $($A $DB $PRV "select string_agg(ledger||':'||kind, ',' order by at) from public.financial_adjustments")"
echo "                -> freelancer: $($A $DB $FR "select string_agg(ledger||':'||kind, ',' order by at) from public.financial_adjustments")"
echo "                -> in-house tech: $($A $DB $T "select count(*) from public.financial_adjustments")"
echo "provider deletes history: $(ok "$($A $DB $PRV "delete from public.financial_adjustments returning 1")")"
C2=$($A $DB $PLN "select public.request_change('$E1', 'More', 'x')")
echo "change line with unknown category: $(ok "$($A $DB $ADM "select public.propose_change('$C2', '[{\"label\":\"x\",\"qty\":1,\"rate\":1,\"category\":\"bribes\"}]', 0, '', '', '')")")"
echo "change line with category 'equipment': $(ok "$($A $DB $ADM "select public.propose_change('$C2', '[{\"label\":\"Mic\",\"qty\":1,\"rate\":40,\"category\":\"equipment\"}]', 0, '', '', '')")") -> stored: $($P -c "select lines->0->>'category' from public.change_revisions where change_id='$C2'")"
