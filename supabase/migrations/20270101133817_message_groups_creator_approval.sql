-- Owner direction, 2027-01-01: approving new members is each group creator's choice, not a platform rule.
-- Turns the platform-wide rule off; the Super Admin page no longer shows it. Each group's own "Who can join" applies.
update public.msg_group_rules set always_approve = false, updated_at = now() where id;
