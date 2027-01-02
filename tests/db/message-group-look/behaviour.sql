-- a1 creator, b2 sub admin, c3/d4 members, f6 stranger (fictional; from tests/db/message-groups/stubs.sql)
create function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%', case when coalesce(c, false) then 'PASS: ' else 'FAIL: ' end || n; end $$;
create function pg_temp.err(n text, q text, want text) returns void language plpgsql as $$
declare m text; begin begin execute q; m := null; exception when others then m := sqlerrm; end;
  perform pg_temp.ok(n || coalesce(' [' || m || ']', ''), case when want is null then m is null else position(want in coalesce(m, '')) > 0 end); end $$;
create function pg_temp.u(x text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000000' || x)::uuid $$;
create function pg_temp.be(x text) returns void language sql as $$ select set_config('test.uid', pg_temp.u(x)::text, false) $$;
create function pg_temp.g() returns uuid language sql as $$ select id from public.msg_groups where title = 'Live before' $$;
create function pg_temp.m(b text) returns bigint language sql as $$ select id from public.msg_group_messages where body = b $$;
create function pg_temp.row(b text) returns jsonb language sql as $$ select x from jsonb_array_elements(public.my_group_messages(pg_temp.g())) x where x ->> 'body' = b $$;
select pg_temp.be('c3');
select pg_temp.ok('L1 existing groups and messages are unchanged', public.my_group(pg_temp.g()) ->> 'backdrop' = 'plain' and pg_temp.row('from before') -> 'reply' = 'null' and pg_temp.row('from before') -> 'reactions' = '[]');
select pg_temp.err('L2 a member reacts', $q$select public.msg_group_react(pg_temp.m('from before'), 'thumbs')$q$, null);
select pg_temp.be('d4'); select public.msg_group_react(pg_temp.m('from before'), 'thumbs');
select pg_temp.ok('L3 counted, and marked as mine', pg_temp.row('from before') -> 'reactions' = '[{"n": 2, "mine": true, "emoji": "thumbs"}]');
select public.msg_group_react(pg_temp.m('from before'), 'party');
select pg_temp.ok('L4 changing keeps one per person', (select count(*) from public.msg_group_reactions) = 2 and jsonb_array_length(pg_temp.row('from before') -> 'reactions') = 2);
select public.msg_group_react(pg_temp.m('from before'), 'party');
select pg_temp.ok('L5 the same one again takes it off', (select count(*) from public.msg_group_reactions) = 1);
select pg_temp.err('L6 only the listed emoji', $q$select public.msg_group_react(pg_temp.m('from before'), 'rude')$q$, 'check constraint');
select pg_temp.be('f6'); select pg_temp.err('L7 strangers can''t react', $q$select public.msg_group_react(pg_temp.m('from before'), 'thumbs')$q$, 'Message not found');
select pg_temp.be('c3'); select public.msg_group_send(pg_temp.g(), 'a reply', null, pg_temp.m('from before'));
select pg_temp.ok('L8 a reply carries the quote', pg_temp.row('a reply') -> 'reply' ->> 'body' = 'from before' and pg_temp.row('a reply') -> 'reply' ->> 'name' = 'Person a1');
select pg_temp.err('L9 a stranger''s or missing message can''t be quoted', $q$select public.msg_group_send(pg_temp.g(), 'x', null, 999999)$q$, 'can''t reply');
select pg_temp.ok('L10 calls without a reply still work, old ones too', public.msg_group_send(pg_temp.g(), 'plain') ->> 'state' = 'posted' and public.msg_group_post(pg_temp.g(), 'older app') > 0);
-- someone who joined later
select pg_temp.be('a1'); update public.msg_group_messages set created_at = now() - interval '1 day' where body = 'from before';
insert into public.msg_group_members (group_id, user_id, joined_at) values (pg_temp.g(), pg_temp.u('e5'), now() - interval '1 hour');
select pg_temp.be('e5');
select pg_temp.ok('L11 a later member sees the reply but not what it quotes', pg_temp.row('a reply') -> 'reply' ->> 'gone' = 'true' and pg_temp.row('a reply') -> 'reply' ->> 'body' is null and pg_temp.row('a reply') -> 'reply' ->> 'name' is null);
select pg_temp.err('L12 and can''t react to or quote it', $q$select public.msg_group_react(pg_temp.m('from before'), 'thumbs')$q$, 'Message not found');
select pg_temp.be('a1'); select public.msg_group_unpost(pg_temp.m('from before')); select pg_temp.be('c3');
select pg_temp.ok('L13 deleting the original empties the quote', pg_temp.row('a reply') -> 'reply' ->> 'gone' = 'true' and pg_temp.row('a reply') -> 'reply' ->> 'body' is null);
-- moderator still in charge
update public.msg_group_rules set ai_mod = true; select public.msg_group_send(pg_temp.g(), 'waiting', null, pg_temp.m('plain'));
select pg_temp.ok('L14 a reply is checked like any message', (select state from public.msg_group_messages where body = 'waiting') = 'checking');
select pg_temp.be('d4'); select pg_temp.err('L15 nobody reacts to a waiting message', $q$select public.msg_group_react(pg_temp.m('waiting'), 'thumbs')$q$, 'Message not found');
select public.msg_mod_result(pg_temp.m('waiting'), 'clean', '{}');
select pg_temp.ok('L16 once posted it keeps its quote', pg_temp.row('waiting') -> 'reply' ->> 'body' = 'plain');
-- background
select pg_temp.err('L17 members can''t change the background', $q$select public.msg_group_save(pg_temp.g(), '{"backdrop":"sky"}')$q$, 'Only the group''s creator');
select pg_temp.be('a1'); select public.msg_group_save(pg_temp.g(), '{"backdrop":"sky"}');
select pg_temp.ok('L18 the creator can', public.my_group(pg_temp.g()) ->> 'backdrop' = 'sky');
select pg_temp.err('L19 only listed ones', $q$select public.msg_group_save(pg_temp.g(), '{"backdrop":"url(x)"}')$q$, 'check constraint');
select pg_temp.err('L20 no picture chosen: refused', $q$select public.msg_group_save(pg_temp.g(), '{"backdrop":"photo"}')$q$, 'check constraint');
insert into storage.objects values ('group-photos', pg_temp.g() || '/' || pg_temp.u('a1') || '/22222222-2222-2222-2222-222222222222.jpg');
select public.msg_group_save(pg_temp.g(), jsonb_build_object('backdrop_photo', (select name from storage.objects)));
select pg_temp.ok('L21 a picture becomes the background', public.my_group(pg_temp.g()) ->> 'backdrop' = 'photo'); select pg_temp.be('d4');
select pg_temp.ok('L22 members can load it', public.msg_photo_see((select name from storage.objects))); select pg_temp.be('f6');
select pg_temp.ok('L23 strangers can''t', not public.msg_photo_see((select name from storage.objects)));
select pg_temp.be('a1'); select public.msg_group_save(pg_temp.g(), '{"backdrop_photo":""}');
select pg_temp.ok('L24 removing it goes back to plain', public.my_group(pg_temp.g()) ->> 'backdrop' = 'plain' and public.my_group(pg_temp.g()) ->> 'backdrop_photo' is null);
update public.msg_groups set suspended_at = now() where id = pg_temp.g(); select pg_temp.be('c3');
select pg_temp.err('L25 a paused group is read-only for reactions too', $q$select public.msg_group_react(pg_temp.m('plain'), 'thumbs')$q$, 'read-only');
select pg_temp.ok('L26 no direct table access; only members call it; safe settings', not exists (select 1 from unnest(array['anon','authenticated']) r, unnest(array['select','insert','update','delete']) p where has_table_privilege(r, 'public.msg_group_reactions', p))
  and not has_function_privilege('anon', 'public.msg_group_react(bigint,text)', 'execute') and not has_function_privilege('authenticated', 'public.msg_visible(uuid,bigint)', 'execute') and has_function_privilege('authenticated', 'public.msg_group_send(uuid,text,text,bigint)', 'execute')
  and (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^(msg_|my_group|admin_group)'));
