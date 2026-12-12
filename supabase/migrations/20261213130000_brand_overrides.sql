-- Branding Phase B: company and personal accent colors (Proposal 4, revision 3). Ships OFF (flag brand_overrides).
-- NOT applied to the pilot. Colors change only through the RPCs below; clients have no write privilege on the new
-- columns, and this migration REFUSES to apply if a table-level INSERT/UPDATE grant exists that would bypass the
-- column protection (a column REVOKE does not remove a table-level grant).

do $$ begin
  if has_table_privilege('authenticated', 'public.orgs', 'INSERT') or has_table_privilege('authenticated', 'public.orgs', 'UPDATE')
     or has_table_privilege('authenticated', 'public.profiles', 'INSERT') or has_table_privilege('authenticated', 'public.profiles', 'UPDATE')
     or has_table_privilege('anon', 'public.orgs', 'INSERT') or has_table_privilege('anon', 'public.orgs', 'UPDATE')
     or has_table_privilege('anon', 'public.profiles', 'INSERT') or has_table_privilege('anon', 'public.profiles', 'UPDATE') then
    raise exception 'brand_overrides: a table-level write grant on orgs/profiles would bypass the accent column protection; resolve before applying';
  end if;
end $$;

insert into public.feature_flags (key, name, description, routes, status, allow_users, rollout_pct)
values ('brand_overrides', 'Custom colors', 'Company and personal accent colors', '{}', 'off', '{}', 100) on conflict (key) do nothing;

alter table public.orgs add column if not exists accent_color text check (accent_color ~ '^#[0-9A-F]{6}$');
alter table public.profiles add column if not exists accent_color text check (accent_color ~ '^#[0-9A-F]{6}$'),
  add column if not exists accent_source text not null default 'company' check (accent_source in ('brand', 'company', 'personal'));
-- Belt and braces: no column-level write privilege on the new columns for any client role.
revoke insert (accent_color), update (accent_color) on public.orgs from public, anon, authenticated;
revoke insert (accent_color, accent_source), update (accent_color, accent_source) on public.profiles from public, anon, authenticated;

-- ---------- contrast math: exact mirror of src/lib/contrast.ts ----------
create or replace function public.brand_lin(c int) returns double precision language sql immutable parallel safe set search_path = '' as $$
  select case when c::double precision / 255 <= 0.04045 then (c::double precision / 255) / 12.92
              else power(((c::double precision / 255) + 0.055) / 1.055, 2.4) end $$;
create or replace function public.brand_lum(h text) returns double precision language sql immutable parallel safe set search_path = '' as $$
  select 0.2126 * public.brand_lin(('x' || substr(h, 2, 2))::bit(8)::int) + 0.7152 * public.brand_lin(('x' || substr(h, 4, 2))::bit(8)::int)
       + 0.0722 * public.brand_lin(('x' || substr(h, 6, 2))::bit(8)::int) $$;
create or replace function public.brand_ratio(a text, b text) returns double precision language sql immutable parallel safe set search_path = '' as $$
  select (greatest(public.brand_lum(a), public.brand_lum(b)) + 0.05) / (least(public.brand_lum(a), public.brand_lum(b)) + 0.05) $$;
create or replace function public.brand_mix(h text, t text, k int) returns text language sql immutable parallel safe set search_path = '' as $$
  select '#' || upper(string_agg(lpad(to_hex(((c * 100 + (d - c) * k + 50) / 100)), 2, '0'), '' order by i))
  from (select i, ('x' || substr(h, i, 2))::bit(8)::int as c, ('x' || substr(t, i, 2))::bit(8)::int as d from unnest(array[2, 4, 6]) i) s $$;
create or replace function public.brand_worst(c text, m text) returns double precision language sql immutable parallel safe set search_path = '' as $$
  select min(public.brand_ratio(c, s)) from unnest(case m when 'light' then array['#FFFFFF','#EFEFF3','#F4F4F6'] else array['#17151F','#13111C','#0A090F'] end) s $$;

-- Derived accent, hover, ink and on-accent text for a mode; null when the color can't be made readable.
create or replace function public.brand_derive(p_hex text, p_mode text) returns jsonb
language plpgsql immutable parallel safe set search_path = '' as $$
declare h text := upper(btrim(p_hex)); tgt text; k int; c text; acc text; ink text; onc text; card text; soft text;
begin
  if h is null or h !~ '^#[0-9A-F]{6}$' or p_mode not in ('light', 'dark') then return null; end if;
  tgt := case p_mode when 'light' then '#000000' else '#FFFFFF' end;
  for k in 0..25 loop c := public.brand_mix(h, tgt, k); if public.brand_worst(c, p_mode) >= 3 then acc := c; exit; end if; end loop;
  for k in 0..60 loop c := public.brand_mix(h, tgt, k); if public.brand_worst(c, p_mode) >= 4.5 then ink := c; exit; end if; end loop;
  if acc is null or ink is null then return null; end if;
  onc := case when public.brand_ratio('#FFFFFF', acc) >= 4.5 then '#FFFFFF' when public.brand_ratio('#111111', acc) >= 4.5 then '#111111' end;
  if onc is null then return null; end if;
  -- soft highlight background: accent mixed 85-100% toward the card (100 = the card, where ink already passes); ink must reach 4.5:1 on it
  card := case p_mode when 'light' then '#FFFFFF' else '#17151F' end;
  for k in 85..100 loop c := public.brand_mix(acc, card, k); if public.brand_ratio(ink, c) >= 4.5 then soft := c; exit; end if; end loop;
  if soft is null then return null; end if;
  return jsonb_build_object('accent', acc, 'hover', public.brand_mix(acc, tgt, 10), 'ink', ink, 'on', onc, 'soft', soft);
end $$;
create or replace function public.accent_passes(p_hex text) returns boolean language sql immutable parallel safe set search_path = '' as $$
  select public.brand_derive(p_hex, 'light') is not null and public.brand_derive(p_hex, 'dark') is not null $$;

-- ---------- RPCs ----------
create or replace function public.set_org_accent(p_org uuid, p_color text) returns void
language plpgsql security definer set search_path = '' as $$
declare c text := nullif(upper(btrim(coalesce(p_color, ''))), '');
begin
  if (select auth.uid()) is null or not public.feature_on('brand_overrides') then raise exception 'Custom colors are off'; end if;
  if not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = (select auth.uid()) and m.role = 'admin')
    then raise exception 'Only a company admin can change its color'; end if;
  if c is not null and (c !~ '^#[0-9A-F]{6}$' or not public.accent_passes(c))
    then raise exception 'Use a 6-digit hex color that stays readable in light and dark mode'; end if;
  update public.orgs set accent_color = c where id = p_org;
  insert into public.activity (event_id, actor, action, detail) values (null, (select auth.uid()), 'org_accent_changed', p_org::text || ': ' || coalesce(c, 'brand default'));
end $$;

create or replace function public.set_my_accent(p_source text, p_color text) returns void
language plpgsql security definer set search_path = '' as $$
declare c text := nullif(upper(btrim(coalesce(p_color, ''))), '');
begin
  if (select auth.uid()) is null or not public.feature_on('brand_overrides') then raise exception 'Custom colors are off'; end if;
  if p_source not in ('brand', 'company', 'personal') then raise exception 'Choose brand, company or personal'; end if;
  if c is not null and (c !~ '^#[0-9A-F]{6}$' or not public.accent_passes(c))
    then raise exception 'Use a 6-digit hex color that stays readable in light and dark mode'; end if;
  update public.profiles set accent_source = p_source, accent_color = c where id = (select auth.uid());
end $$;

revoke execute on function public.brand_lin(int), public.brand_lum(text), public.brand_ratio(text, text), public.brand_mix(text, text, int),
  public.brand_worst(text, text), public.brand_derive(text, text), public.accent_passes(text),
  public.set_org_accent(uuid, text), public.set_my_accent(text, text) from public, anon;
-- Pure math helpers (no data access) stay callable so accent_passes works for signed-in previews.
grant execute on function public.brand_lin(int), public.brand_lum(text), public.brand_ratio(text, text), public.brand_mix(text, text, int),
  public.brand_worst(text, text), public.brand_derive(text, text), public.accent_passes(text),
  public.set_org_accent(uuid, text), public.set_my_accent(text, text) to authenticated;
