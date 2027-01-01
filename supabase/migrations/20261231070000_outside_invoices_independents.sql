-- Outside-client invoices: include independent freelancers (owner report 2026-12-31: "don't see it").
-- The first version only counted freelancers on a labor company's roster. The app also treats someone with no company
-- and no roster as a freelancer (they see the Freelancer workstation), so they can invoice outside clients too.
-- Still refused: in-house staff only (on rosters only as staff) and company accounts that aren't on any roster as a freelancer.
-- Only outside_invoice_allowed() changes. Rollback: supabase/rollback/20261231070000_outside_invoices_independents_rollback.sql
begin;

create or replace function public.outside_invoice_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.labor_roster r where r.user_id = (select auth.uid()) and not r.staff)
    or (not exists (select 1 from public.memberships m where m.user_id = (select auth.uid()))
        and not exists (select 1 from public.labor_roster r where r.user_id = (select auth.uid())))) $$;

commit;
