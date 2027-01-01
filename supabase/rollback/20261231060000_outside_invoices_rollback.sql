-- Rollback for 20261231060000_outside_invoices.sql. Removes outside clients and invoices (and their emailed links),
-- and puts the invoice email functions back exactly as they were. Other invoices and accounts are untouched.
begin;
delete from public.invoice_shares where kind = 'outside';
alter table public.invoice_shares drop constraint invoice_shares_kind_check;
alter table public.invoice_shares add constraint invoice_shares_kind_check check (kind in ('client','labor','crew'));

create or replace function public.invoice_share_sender_ok(p_kind text, p_id uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_event uuid; v_org uuid; v_user uuid; v_status text;
begin
  if (select auth.uid()) is null or p_id is null then return false; end if;
  if p_kind = 'client' then
    select i.event_id, e.production_org, i.status into v_event, v_org, v_status
      from public.invoices i join public.events e on e.id = i.event_id where i.id = p_id;
    return coalesce(v_status in ('sent','paid') and public.event_role(v_event) = 'production'
      and public.is_member(v_org) and not public.is_inhouse_tech(v_org), false);
  elsif p_kind = 'labor' then
    select labor_org, status into v_org, v_status from public.labor_invoices where id = p_id;
    return coalesce(v_status in ('sent','paid') and public.is_member(v_org) and not public.is_inhouse_tech(v_org), false);
  elsif p_kind = 'crew' then
    select user_id, status into v_user, v_status from public.crew_invoices where id = p_id;
    return coalesce(v_status in ('sent','paid') and v_user = (select auth.uid()), false);
  end if;
  return false;
end $$;

create or replace function public.invoice_share_doc(p_kind text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d jsonb;
begin
  if p_kind = 'client' then
    select jsonb_build_object('kind', 'client', 'invoice_kind', i.kind, 'number', i.number, 'status', i.status, 'lines', i.lines,
        'subtotal', i.subtotal, 'tax_rate', i.tax_rate, 'total', i.total, 'due_date', i.due_date, 'notes', i.notes,
        'issued', coalesce(i.sent_at, i.created_at), 'paid_at', i.paid_at, 'show', e.name, 'show_start', e.start_date, 'show_end', e.end_date,
        'from', coalesce(po.name, 'Production company'), 'to', coalesce(pl.name, 'Client'))
      into d from public.invoices i join public.events e on e.id = i.event_id
      left join public.orgs po on po.id = e.production_org left join public.orgs pl on pl.id = e.planner_org
      where i.id = p_id and i.status <> 'draft';
  elsif p_kind = 'labor' then
    select jsonb_build_object('kind', 'labor', 'number', li.number, 'status', li.status, 'lines', li.lines, 'subtotal', li.total, 'tax_rate', 0,
        'total', li.total, 'due_date', li.due_date, 'notes', li.notes, 'issued', li.created_at, 'paid_at', li.paid_at, 'show', e.name,
        'from', coalesce(lo.name, 'Labor company'), 'to', coalesce(po.name, 'Production company'))
      into d from public.labor_invoices li left join public.events e on e.id = li.event_id
      left join public.orgs lo on lo.id = li.labor_org left join public.orgs po on po.id = li.production_org
      where li.id = p_id;
  elsif p_kind = 'crew' then
    select jsonb_build_object('kind', 'crew', 'number', c.number, 'status', c.status, 'lines', c.lines, 'subtotal', c.total, 'tax_rate', 0,
        'total', c.total, 'due_date', null, 'notes', c.notes, 'issued', c.created_at, 'paid_at', c.paid_at,
        'from', coalesce(nullif(p.full_name, ''), 'Crew member'), 'to', coalesce(lo.name, 'Labor company'))
      into d from public.crew_invoices c left join public.profiles p on p.id = c.user_id left join public.orgs lo on lo.id = c.labor_org
      where c.id = p_id;
  end if;
  return d;
end $$;

drop function if exists public.outside_invoice_get(uuid);
drop function if exists public.outside_invoices_mine();
drop function if exists public.outside_invoice_set(uuid, text, text);
drop function if exists public.outside_invoice_save(uuid, uuid, jsonb, numeric, date, text);
drop function if exists public.outside_client_delete(uuid);
drop function if exists public.outside_client_save(uuid, text, text, text);
drop function if exists public.outside_clients_mine();
drop function if exists public.outside_email_ok(text);
drop function if exists public.outside_invoice_allowed();
drop table if exists public.outside_invoices;
drop table if exists public.outside_clients;
drop sequence if exists public.outside_invoice_no_seq;
commit;
