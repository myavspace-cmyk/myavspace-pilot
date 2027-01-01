-- Rollback for 20261231070000_outside_invoices_independents.sql: rostered freelancers only again (as in 20261231060000).
begin;

create or replace function public.outside_invoice_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and exists (select 1 from public.labor_roster r where r.user_id = (select auth.uid()) and not r.staff) $$;

commit;
