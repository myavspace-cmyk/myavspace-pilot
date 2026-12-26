-- Follow-up to 20261226070000_ae_sales_workspace. Apply together with it, through the approved migration process.
-- 1. The app's "Void quote" action calls sales_quote_void; the sales migration revoked it from signed-in users and
--    never granted it back. Grant it like the other checked entry points (it still requires the quotes permission
--    and ownership of the company, checked inside the function).
-- 2. Sales outreach email ships switched off. An admin turns it on deliberately in Email settings once outreach is
--    approved; until then a Send records the delivery as skipped ("This email type is turned off").
grant execute on function public.sales_quote_void(uuid,uuid) to authenticated;
update public.email_types set enabled = false, updated_at = now() where key = 'sales_outreach' and managed_by = 'app';
