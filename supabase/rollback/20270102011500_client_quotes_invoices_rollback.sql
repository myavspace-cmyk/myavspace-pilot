-- Rollback for 20270102011500_client_quotes_invoices. Run by hand only, after Geovani approves, once the app no longer
-- links to /billing/quotes. Saved documents are kept in *_archive tables (no access for app users).
begin;
drop function public.client_doc_copy(uuid, text), public.client_doc_set(uuid, text), public.client_doc_save(uuid, uuid, text, jsonb),
  public.client_doc_number(uuid, text), public.client_doc_get(uuid), public.client_docs_list(uuid), public.client_doc_settings_save(uuid, jsonb),
  public.client_doc_settings_get(uuid), public.client_doc_days(jsonb), public.client_doc_date(text, text),
  public.client_doc_num(text, numeric, numeric, text), public.client_docs_allowed(uuid);
alter table public.client_docs rename to client_docs_archive;
alter table public.client_doc_settings rename to client_doc_settings_archive;
commit;
