-- DRAFT ONLY: NOT A MIGRATION. Additions from the Connected Event Operations cycle (2026-12-15), for the consolidated
-- database review (docs/plans/db-architecture-review-package.md). Do not move into supabase/migrations or apply without
-- independent review and owner approval. Syntax and behaviour checked against stub tables in a throwaway local Postgres 16.

-- A1. Planner readiness: counts only. No item names, quantities, costs, shortage detail or people. Used by #50
--     (planner_readiness). Planners can't call gear_availability (sees_gear), so shortages come from an internal helper
--     that is never granted to users.
create or replace function public.gear_short_exists(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  -- the same rule as gear_availability's "short" column, without its caller check (internal use only)
  select false  -- REVIEW: replace with the shared availability body, refactored out of gear_availability()
$$;
revoke execute on function public.gear_short_exists(uuid) from public, anon, authenticated;

create or replace function public.event_readiness(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare n_sec int; n_ready int; n_lines int; n_loaded int;
begin
  if coalesce(public.event_role(p_event), '') not in ('planner', 'production') then return null; end if;
  select count(*), count(*) filter (where s.flag is null and exists (select 1 from public.gear_lines l where l.section_id = s.id))
    into n_sec, n_ready from public.gear_sections s where s.event_id = p_event;
  select count(*), count(*) filter (where l.status in ('loaded', 'returned')) into n_lines, n_loaded from public.gear_lines l where l.event_id = p_event;
  return jsonb_build_object('sections', n_sec, 'ready_sections', n_ready, 'gear',
    case when n_sec = 0 then 'none'
         when n_ready < n_sec or public.gear_short_exists(p_event) then 'preparing'
         when n_lines > 0 and n_loaded = n_lines then 'loaded'
         else 'ready' end);
end $$;
revoke execute on function public.event_readiness(uuid) from public, anon;
grant execute on function public.event_readiness(uuid) to authenticated;

-- A2. Gear drafting fixes (found by the #61 gear-list check):
--   a) credit or removal lines (negative price) in an approved change are not drafted as gear sections;
--   b) when a quote is approved again, sections drafted from it whose line changed (label, quantity) or disappeared are
--      flagged for the warehouse instead of staying silently out of date. Nothing is deleted or re-filled automatically.
--   (a) is one line in draft_gear_sections, after "continue when v_label is null;":
--       continue when p_source = 'change' and coalesce(nullif(ln->>'rate', '')::numeric, 0) < 0;
create or replace function public.flag_changed_quote_sections(p_event uuid, p_quote uuid, p_lines jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.gear_sections s set flag = 'change'
   where s.event_id = p_event and s.source = 'quote' and s.quote_id = p_quote and s.line_no is not null and s.flag is distinct from 'change'
     and (s.line_no > jsonb_array_length(p_lines)
          or public.gear_norm(p_lines -> (s.line_no - 1) ->> 'label') <> public.gear_norm(s.label)
          or nullif(p_lines -> (s.line_no - 1) ->> 'qty', '')::numeric is distinct from s.quote_qty);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.flag_changed_quote_sections(uuid, uuid, jsonb) from public, anon, authenticated;
--   called from trg_quote_gear on (re-)approval, before draft_gear_sections:
--       perform public.flag_changed_quote_sections(new.event_id, new.id, new.lines);

-- A3. Confidential events (profiles disclosure rule). Set by the production or planner company; read only by pro_profile.
alter table public.events add column confidential boolean not null default false;

-- A4. Portable profiles (profiles-proposal.md). Writes via RPCs only; no table write grants.
create table public.profile_verified_work (
  user_id uuid not null references auth.users on delete cascade,
  offer_id uuid not null references public.offers on delete cascade,
  show_client boolean not null default false,
  visible boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, offer_id));
create table public.profile_references (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  company text check (length(company) <= 120),
  relationship text check (length(relationship) <= 120),
  contact_email text not null check (length(contact_email) <= 254),   -- never returned by pro_profile
  consent_token_hash bytea, consented_at timestamptz,
  visible boolean not null default false, hidden_by_admin_at timestamptz,
  created_at timestamptz not null default now());
create table public.profile_share_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  token_hash bytea not null unique,                                     -- sha256 of a 32-byte random token; token never stored
  scope jsonb not null default '{}'::jsonb,
  expires_at timestamptz not null check (expires_at <= created_at + interval '90 days'),
  revoked_at timestamptz, last_used_at timestamptz,
  created_at timestamptz not null default now());
alter table public.profile_verified_work enable row level security;
alter table public.profile_references enable row level security;
alter table public.profile_share_links enable row level security;
create policy pvw_own on public.profile_verified_work for select to authenticated using (user_id = (select auth.uid()));
create policy pref_own on public.profile_references for select to authenticated using (user_id = (select auth.uid()));
create policy psl_own on public.profile_share_links for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete, truncate on public.profile_verified_work, public.profile_references, public.profile_share_links from anon, authenticated;
-- Everyone else reads these only through pro_profile(p_slug, p_as, p_token), which returns the disclosure-safe fields
-- (position, month/year, city, labor company; production company only if show_client and the event isn't confidential).

-- ROLLBACK (draft): drop the three profile tables; drop column events.confidential; drop functions event_readiness,
-- gear_short_exists, flag_changed_quote_sections; restore draft_gear_sections and trg_quote_gear from 20261205010000.
