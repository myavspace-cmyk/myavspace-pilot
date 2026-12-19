-- Phase 1d: crew invoices from in-house freelancers go to the production company's Billing page.
-- * At a production company only admins and labor coordinators see crew invoices, get notified, and record payment
--   (other office staff and in-house technicians don't see what crew are paid). Outside companies unchanged.
-- * In-house team members (employees) are paid through payroll, so their shifts are not billable.

drop policy if exists crew_invoices_select on public.crew_invoices;
create policy crew_invoices_select on public.crew_invoices for select to authenticated
  using (user_id = (select auth.uid()) or public.handles_crew(labor_org));
drop policy if exists crew_invoice_items_select on public.crew_invoice_items;
create policy crew_invoice_items_select on public.crew_invoice_items for select to authenticated
  using (exists (select 1 from public.crew_invoices i where i.id = crew_invoice_items.invoice_id
    and (i.user_id = (select auth.uid()) or public.handles_crew(i.labor_org))));

CREATE OR REPLACE FUNCTION public.billable_hours()
 RETURNS TABLE(offer_id uuid, labor_org uuid, labor_name text, event_name text, job_position text, work_date date, hours numeric, rate numeric, amount numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select o.id, r.labor_org, l.name, e.name, r.position, r.work_date, w.hours, p.pay_rate, round(w.hours * p.pay_rate, 2)
  from public.offers o join public.worked_hours w on w.offer_id = o.id and w.status = 'approved'
  join public.offer_pay p on p.offer_id = o.id
  join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id join public.orgs l on l.id = r.labor_org
  where o.freelancer_id = auth.uid()
    -- in-house team members (employees) are paid through payroll, not crew invoices
    and not exists (select 1 from public.labor_roster lr where lr.labor_org = r.labor_org and lr.user_id = o.freelancer_id and lr.staff)
    and not exists (select 1 from public.crew_invoice_items i join public.crew_invoices c on c.id = i.invoice_id where i.offer_id = o.id and c.status <> 'void')
  order by r.work_date;
$function$;

CREATE OR REPLACE FUNCTION public.create_crew_invoice(p_offers uuid[], p_notes text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare org uuid; n int; orgs int; iid uuid; ln jsonb; tot numeric;
begin
  p_offers := array(select distinct unnest(p_offers));
  if coalesce(array_length(p_offers, 1), 0) = 0 then raise exception 'Pick the shifts to bill'; end if;
  select count(*), count(distinct b.labor_org), min(b.labor_org::text)::uuid into n, orgs, org from public.billable_hours() b where b.offer_id = any(p_offers);
  if n = 0 then raise exception 'Those shifts are not ready to bill'; end if;
  if orgs > 1 then raise exception 'Bill one labor company per invoice'; end if;
  if n <> array_length(p_offers, 1) then raise exception 'Some shifts are already billed or not approved'; end if;
  select jsonb_agg(jsonb_build_object('label', b.event_name || ' · ' || b.job_position || ' · ' || to_char(b.work_date, 'Mon DD'), 'qty', b.hours, 'rate', b.rate) order by b.work_date), sum(b.amount)
    into ln, tot from public.billable_hours() b where b.offer_id = any(p_offers);
  insert into public.crew_invoices (user_id, labor_org, lines, total, notes) values (auth.uid(), org, ln, tot, nullif(left(trim(p_notes), 1000), '')) returning id into iid;
  insert into public.crew_invoice_items (offer_id, invoice_id) select unnest(p_offers), iid
    on conflict (offer_id) do update set invoice_id = excluded.invoice_id;
  if exists (select 1 from public.orgs x where x.id = org and x.kind = 'production') then
    perform public.notify_coordinators(org, null, 'crew_invoice', coalesce((select full_name from public.profiles where id = auth.uid()), 'Crew') || ' sent an invoice for $' || to_char(tot, 'FM999,990.00'), '/billing');
  else
    perform public.notify_org(org, null, 'crew_invoice', coalesce((select full_name from public.profiles where id = auth.uid()), 'Crew') || ' sent an invoice for $' || to_char(tot, 'FM999,990.00'), '/billing');
  end if;
  return iid;
end $function$;

CREATE OR REPLACE FUNCTION public.crew_invoice_senders(p_org uuid)
 RETURNS TABLE(user_id uuid, full_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select distinct p.id, p.full_name from public.crew_invoices i join public.profiles p on p.id = i.user_id where i.labor_org = p_org and public.handles_crew(p_org);
$function$;

CREATE OR REPLACE FUNCTION public.set_crew_invoice(p_invoice uuid, p_status text, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i public.crew_invoices;
begin
  select * into i from public.crew_invoices where id = p_invoice for update;
  if i.id is null then raise exception 'Invoice not found'; end if;
  if p_status = 'paid' then
    if not public.handles_crew(i.labor_org) then raise exception 'Only the labor company can record payment'; end if;
    if i.status <> 'sent' then raise exception 'Only open invoices can be marked paid'; end if;
    update public.crew_invoices set status = 'paid', paid_at = now(), paid_note = nullif(left(trim(p_note), 200), '') where id = p_invoice;
    perform public.notify_user(i.user_id, null, 'crew_paid', i.number || ' was recorded as paid', '/invoices');
  elsif p_status = 'void' then
    if i.user_id <> auth.uid() then raise exception 'Only the sender can void this invoice'; end if;
    if i.status <> 'sent' then raise exception 'Only open invoices can be voided'; end if;
    update public.crew_invoices set status = 'void' where id = p_invoice;
  else raise exception 'Unknown status'; end if;
end $function$;
