update public.labor_roster r set default_rate = case p.email when 'tech.jordan@example.com' then 55 else 48 end, rate_unit = 'hour'
from public.profiles p
where p.id = r.user_id and p.email in ('tech.jordan@example.com','tech.sam@example.com')
  and r.labor_org = (select id from public.orgs where name = 'Coastline Crew Co') and r.default_rate is null;
