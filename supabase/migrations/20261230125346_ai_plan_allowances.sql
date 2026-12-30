-- Configure AI allowances in the existing plan catalog. No price, payment, subscription,
-- feature switch or provider configuration is changed by this migration.
-- Preserve any administrator-configured AI values and all unrelated plan limits.
update public.plans as p
set limits = p.limits || jsonb_build_object(
      'ai_voice_minutes', case when p.code in ('free_basic', 'pl_basic') then 5 else 60 end,
      'ai_text_messages', case when p.code in ('free_basic', 'pl_basic') then 20 else 200 end,
      'ai_advanced', case when p.code in ('free_basic', 'pl_basic') then 0 else 1 end
    ),
    updated_at = now()
where (p.acct, p.code) in (
  ('free', 'free_basic'), ('free', 'free_pro'),
  ('planner', 'pl_basic'), ('planner', 'pl_std'),
  ('production', 'co_pct'), ('production', 'co_flat'),
  ('labor', 'lab_pct'), ('labor', 'lab_flat')
)
and not (p.limits ?| array['ai_voice_minutes', 'ai_text_messages', 'ai_advanced']);

-- Keep the new fields compatible with the admin editor and app reader.
alter table public.plans add constraint plans_ai_allowance_values check (
  (not (limits ? 'ai_voice_minutes') or
    (jsonb_typeof(limits->'ai_voice_minutes') = 'number' and limits->>'ai_voice_minutes' ~ '^[0-9]{1,4}$'))
  and (not (limits ? 'ai_text_messages') or
    (jsonb_typeof(limits->'ai_text_messages') = 'number' and limits->>'ai_text_messages' ~ '^[0-9]{1,4}$'))
  and (not (limits ? 'ai_advanced') or
    (jsonb_typeof(limits->'ai_advanced') = 'number' and limits->>'ai_advanced' in ('0', '1')))
);

-- Optional offers are configured per plan. Zero expiry means no expiration.
alter table public.plans add constraint plans_ai_offer_values check (
  (not (limits ?| array['ai_pack_minutes','ai_pack_price_cents','ai_pack_expiry_days']) or coalesce(
    jsonb_typeof(limits->'ai_pack_minutes') = 'number' and limits->>'ai_pack_minutes' ~ '^[1-9][0-9]{0,3}$'
    and jsonb_typeof(limits->'ai_pack_price_cents') = 'number' and limits->>'ai_pack_price_cents' ~ '^[1-9][0-9]{0,5}$'
    and jsonb_typeof(limits->'ai_pack_expiry_days') = 'number' and limits->>'ai_pack_expiry_days' ~ '^(0|[1-9][0-9]{0,3})$', false))
  and (not (limits ?| array['ai_plus_minutes','ai_plus_price_cents']) or coalesce(
    jsonb_typeof(limits->'ai_plus_minutes') = 'number' and limits->>'ai_plus_minutes' ~ '^[1-9][0-9]{0,3}$'
    and jsonb_typeof(limits->'ai_plus_price_cents') = 'number' and limits->>'ai_plus_price_cents' ~ '^[1-9][0-9]{0,5}$', false))
);
