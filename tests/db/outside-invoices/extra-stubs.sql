-- On top of tests/db/invoice-email/stubs.sql: the labor roster (who is a freelancer).
create table public.labor_roster (labor_org uuid, user_id uuid, staff boolean not null default false);
create table public.memberships (org_id uuid, user_id uuid, role text default 'member');
