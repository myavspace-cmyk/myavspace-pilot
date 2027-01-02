-- Rollback for 20270102015500_client_invoice_payments. Run by hand only, after Geovani approves. Removes one read-only
-- function; the Invoices page then leaves these payments out of its chart. No data is touched.
begin;
drop function public.client_invoice_payments(uuid);
commit;
