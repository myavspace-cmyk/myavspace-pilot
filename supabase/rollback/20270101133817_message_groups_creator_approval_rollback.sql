-- Puts the platform-wide rule back: every group must approve new members.
update public.msg_group_rules set always_approve = true, updated_at = now() where id;
