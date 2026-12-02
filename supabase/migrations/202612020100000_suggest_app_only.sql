-- Suggest a Change is app-wide only. Every new idea goes to MyAVSpace, and only MyAVSpace platform admins
-- (public.pilot_admins) can review, approve, decline or mark implemented. Older company-only ideas stay private
-- to their company and can still be voted on, but nobody outside MyAVSpace can change their status.

create or replace function public.can_review_suggestion(s public.suggestions) returns boolean
language sql stable security definer set search_path = '' as $$
  select s.scope = 'app' and public.is_pilot_admin();
$$;

create or replace function public.suggestion_check(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.suggestions; n int;
begin
  select * into s from public.suggestions where id = p_id;
  select count(*) into n from public.suggestion_votes where suggestion_id = p_id and withdrawn_at is null;
  if s.status = 'open' and s.scope = 'app' and n >= s.threshold then
    update public.suggestions set status = 'review' where id = p_id;
    insert into public.notifications (user_id, kind, title, link)
    select a.user_id, 'suggestion', 'Ready for review: ' || s.title, '/suggest?tab=review' from public.pilot_admins a;
  end if;
end $$;

-- p_scope is kept for older callers but ignored: every new suggestion is app-wide.
create or replace function public.save_suggestion(p_scope text, p_title text, p_body text, p_area text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_kind text; v_sid uuid; v_lbl text;
begin
  if auth.uid() is null then raise exception 'Sign in to suggest a change'; end if;
  if length(coalesce(trim(p_title), '')) < 3 then raise exception 'Give the idea a short title'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Describe the change'; end if;
  select o.kind into v_kind from public.memberships x join public.orgs o on o.id = x.org_id where x.user_id = auth.uid() order by x.org_id limit 1;
  v_lbl := case v_kind when 'planner' then 'Event Planner' when 'production' then 'Production Company' when 'labor' then 'Labor Provider'
           else case when public.is_pilot_admin() then 'MyAVSpace Admin' else 'Freelancer' end end;
  insert into public.suggestions (scope, org_id, owner_user, author, author_label, title, body, area, threshold)
  values ('app', null, null, auth.uid(), v_lbl, left(trim(p_title), 140), left(trim(p_body), 2000), coalesce(nullif(trim(p_area), ''), 'Other'), 2)
  returning id into v_sid;
  insert into public.suggestion_votes (suggestion_id, user_id) values (v_sid, auth.uid());
  perform public.suggestion_check(v_sid);
  return v_sid;
end $$;

-- Status changes: MyAVSpace admins only, app-wide ideas only.
create or replace function public.decide_suggestion(p_id uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.suggestions; v_lbl text;
begin
  if not public.is_pilot_admin() then raise exception 'Only MyAVSpace admins can change a suggestion''s status'; end if;
  select * into s from public.suggestions where id = p_id for update;
  if s.id is null or s.removed_at is not null or not public.can_review_suggestion(s) then raise exception 'Only MyAVSpace admins can change a suggestion''s status'; end if;
  if not ((s.status in ('open','review') and p_status in ('approved','declined')) or (s.status = 'approved' and p_status = 'implemented')) then
    raise exception 'That step is not available for this suggestion'; end if;
  update public.suggestions set status = p_status, decision_note = coalesce(nullif(left(trim(p_note), 500), ''), decision_note) where id = p_id;
  v_lbl := case p_status when 'approved' then 'approved' when 'declined' then 'declined' else 'implemented' end;
  insert into public.notifications (user_id, kind, title, link)
  select v.user_id, 'suggestion', 'Suggestion ' || v_lbl || ': ' || s.title, '/suggest'
  from public.suggestion_votes v where v.suggestion_id = p_id and v.withdrawn_at is null and v.user_id <> auth.uid();
end $$;

create or replace function public.set_suggestion_threshold(p_id uuid, p_threshold int) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.suggestions;
begin
  select * into s from public.suggestions where id = p_id;
  if s.id is null or not public.can_review_suggestion(s) then raise exception 'Only MyAVSpace admins can change the vote threshold'; end if;
  update public.suggestions set threshold = greatest(1, least(500, p_threshold)) where id = p_id;
  perform public.suggestion_check(p_id);
end $$;

-- suggestion_check is internal; callers go through save/vote/threshold.
revoke execute on function public.suggestion_check(uuid) from public, anon, authenticated;
