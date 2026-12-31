create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$
begin raise notice '%', case when coalesce(c, false) then 'PASS: ' else 'FAIL: ' end || n; end $$;
-- Runs q; passes only if it raises an error whose message contains want (or, with want null, if it does not raise).
create or replace function pg_temp.err(n text, q text, want text) returns void language plpgsql as $$
declare m text;
begin
  begin execute q; m := null; exception when others then m := sqlerrm; end;
  perform pg_temp.ok(n || coalesce(' [' || m || ']', ''), case when want is null then m is null else position(want in coalesce(m, '')) > 0 end);
end $$;
create or replace function pg_temp.design(extra int default 0) returns text language sql as $$
  select 'MAVS-MARKETING-DESIGN-V1' || chr(10) || repeat('x', 40 + extra) || chr(10) || '{{first_name}}' $$;
create or replace function pg_temp.msg(cat text, ch text, body text) returns text language sql as $$
  select jsonb_build_object('name', 'n', 'subject', 'Subject here', 'category', cat, 'channels', to_jsonb(string_to_array(ch, ',')),
    'body', body, 'link_url', '/', 'link_label', 'Open')::text $$;
set test.admin = 'yes'; set test.uid = '00000000-0000-0000-0000-00000000000a';
