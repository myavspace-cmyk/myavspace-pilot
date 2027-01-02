-- When each of a company's client invoices was paid, for the monthly chart and numbers on the Invoices page
-- (owner request 2027-01-01). Read-only; same rule as the rest of client quotes and invoices: that company's admins only.
-- New function only. Rollback: supabase/rollback/20270102015500_client_invoice_payments_rollback.sql
begin;
create function public.client_invoice_payments(p_org uuid) returns table(id uuid, paid_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.id, d.paid_at from public.client_docs d
  where d.org_id = p_org and d.kind = 'invoice' and d.status = 'paid' and d.removed_at is null and public.client_docs_allowed(p_org)
  order by d.created_at desc limit 500 $$;
revoke execute on function public.client_invoice_payments(uuid) from public, anon, authenticated;
grant execute on function public.client_invoice_payments(uuid) to authenticated;
commit;
