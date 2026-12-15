create temp table _tz_mapping (event_id uuid primary key, time_zone text not null) on commit drop;
insert into _tz_mapping values ('e0000000-0000-4000-8000-000000000001','America/Chicago'),('e0000000-0000-4000-8000-000000000002','America/Denver'),('e0000000-0000-4000-8000-000000000003','America/Chicago');
create temp table _tz_brief_mapping (brief_id uuid primary key, time_zone text not null) on commit drop;
insert into _tz_brief_mapping values ('f220fb18-7bf6-40ef-b478-96e7fbbce5ae','America/Chicago');
