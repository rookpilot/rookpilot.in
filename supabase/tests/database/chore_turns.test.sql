-- Proves who sees and changes chores and their dates, and how hand-offs work. Run with: npm run db:test
-- Everything happens inside one transaction and is rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(54);

select (now() at time zone 'utc')::date as t \gset

-- Alex owns a house. Sam and Bo are members. Kim is a stranger.
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000071', 'alex@test.dev', '{"full_name": "Alex"}'),
  ('aaaaaaaa-0000-0000-0000-000000000072', 'sam@test.dev', '{"full_name": "Sam"}'),
  ('aaaaaaaa-0000-0000-0000-000000000073', 'bo@test.dev', '{"full_name": "Bo"}'),
  ('aaaaaaaa-0000-0000-0000-000000000074', 'kim@test.dev', '{"full_name": "Kim"}');

create function pg_temp.act_as(person uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', person, 'role', 'authenticated')::text, true);
$$;

select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000071');
insert into public.buildings (id, name, type) values ('bbbbbbbb-0000-0000-0000-000000000071', 'Alex house', 'house');
-- Owners can't add people directly, so the test adds them as the database owner.
reset role;
insert into public.building_members (building_id, user_id) values
  ('bbbbbbbb-0000-0000-0000-000000000071', 'aaaaaaaa-0000-0000-0000-000000000072'),
  ('bbbbbbbb-0000-0000-0000-000000000071', 'aaaaaaaa-0000-0000-0000-000000000073');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000071');

-- Trash every 7 days for Sam, dishes every 7 days for Bo, both starting today.
select public.save_chore(jsonb_build_object('id', 'dddddddd-0000-0000-0000-000000000071', 'building_id', 'bbbbbbbb-0000-0000-0000-000000000071',
  'title', 'Trash', 'assignee_id', 'aaaaaaaa-0000-0000-0000-000000000072', 'repeat', '{"kind": "days", "count": 7}'::jsonb, 'starts_on', :'t'), :'t');
select public.save_chore(jsonb_build_object('id', 'dddddddd-0000-0000-0000-000000000072', 'building_id', 'bbbbbbbb-0000-0000-0000-000000000071',
  'title', 'Dishes', 'assignee_id', 'aaaaaaaa-0000-0000-0000-000000000073', 'repeat', '{"kind": "days", "count": 7}'::jsonb, 'starts_on', :'t'), :'t');

-- The turns' ids, looked up as the server.
reset role;
select
  (select id from public.chore_turns where chore_id = 'dddddddd-0000-0000-0000-000000000071' and due_on = :'t'::date) as sam0,
  (select id from public.chore_turns where chore_id = 'dddddddd-0000-0000-0000-000000000071' and due_on = :'t'::date + 7) as sam7,
  (select id from public.chore_turns where chore_id = 'dddddddd-0000-0000-0000-000000000071' and due_on = :'t'::date + 14) as sam14,
  (select id from public.chore_turns where chore_id = 'dddddddd-0000-0000-0000-000000000071' and due_on = :'t'::date + 21) as sam21,
  (select id from public.chore_turns where chore_id = 'dddddddd-0000-0000-0000-000000000072' and due_on = :'t'::date) as bo0
\gset

create function pg_temp.turn(target uuid) returns public.chore_turns language sql security definer as $$
  select * from public.chore_turns where id = target;
$$;

-- Sam, a member, sees only their own dates and that chore.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000072');
select is((select count(*)::int from public.chore_turns), 9, 'A member sees their own turns');
select is_empty($$ select 1 from public.chore_turns where assignee_id is distinct from 'aaaaaaaa-0000-0000-0000-000000000072' $$,
  'A member sees no one else''s turns');
select results_eq($$ select title from public.chores $$, array['Trash'], 'A member sees only the chores they have a turn of');

-- ...and writes to neither table directly.
select throws_ok($$
  insert into public.chores (building_id, title, repeat, starts_on) values ('bbbbbbbb-0000-0000-0000-000000000071', 'Sneaky', '{"kind": "once"}', current_date)
$$, '42501', null, 'A member cannot add chores directly');
select throws_ok($$ update public.chores set title = 'Sneaky' $$, '42501', null, 'A member cannot edit chores directly');
select is_empty($$ delete from public.chores returning id $$, 'A member cannot delete chores');
select throws_ok(format($$ insert into public.chore_turns (chore_id, building_id, due_on) values ('dddddddd-0000-0000-0000-000000000071', 'bbbbbbbb-0000-0000-0000-000000000071', %L::date + 1) $$, :'t'),
  '42501', null, 'A member cannot add turns directly');
select throws_ok($$ update public.chore_turns set done_at = now() $$, '42501', null, 'A member cannot edit turns directly');
select throws_ok($$ delete from public.chore_turns $$, '42501', null, 'A member cannot delete turns directly');

-- ...and can't touch Bo's date.
select throws_ok(format('select public.complete_chore(%L)', :'bo0'), 'P0002', 'That chore wasn''t found.', 'A member cannot finish someone else''s turn');
select throws_ok(format('select public.reopen_chore(%L)', :'bo0'), 'P0002', null, 'A member cannot reopen someone else''s turn');
select throws_ok(format('select public.hand_off_chore(%L, %L)', :'bo0', 'aaaaaaaa-0000-0000-0000-000000000072'), 'P0002', null,
  'A member cannot take someone else''s turn');
select throws_ok(format('select public.complete_chore(%L)', 'eeeeeeee-0000-0000-0000-000000000000'), 'P0002', 'That chore wasn''t found.',
  'A missing turn gets the same error');

-- ...and can only hand their own to someone in the building.
select throws_ok(format('select public.hand_off_chore(%L, %L)', :'sam7', 'aaaaaaaa-0000-0000-0000-000000000074'), '22023', null,
  'A member cannot hand a turn to someone outside the building');
select throws_ok(format('select public.hand_off_chore(%L, null)', :'sam7'), '42501', null, 'A member cannot unassign a turn');

-- Finishing and reopening their own turn.
select lives_ok(format('select public.complete_chore(%L)', :'sam0'), 'A member can finish their turn');
select is((select done_by from pg_temp.turn(:'sam0')), 'aaaaaaaa-0000-0000-0000-000000000072'::uuid, 'It records who did it');
select lives_ok(format('select public.reopen_chore(%L)', :'sam0'), 'A member can reopen their turn');
select is((select array[done_at::text, done_by::text] from pg_temp.turn(:'sam0')), array[null, null]::text[], 'Reopening clears both');
select public.complete_chore(:'sam0');
select throws_ok(format('select public.hand_off_chore(%L, %L)', :'sam0', 'aaaaaaaa-0000-0000-0000-000000000073'), '22023', null,
  'A finished turn cannot be handed off');

-- Sam hands one date to Bo.
select lives_ok(format('select public.hand_off_chore(%L, %L)', :'sam7', 'aaaaaaaa-0000-0000-0000-000000000073'), 'A member can hand a date to someone in the building');
select is((select count(*)::int from public.chore_turns), 8, 'The giver has one date fewer');
select is_empty(format('select 1 from public.chore_turns where id = %L', :'sam7'), 'The giver no longer sees it');
select is((select assignee_id from pg_temp.turn(:'sam14')), 'aaaaaaaa-0000-0000-0000-000000000072'::uuid, 'The other dates stay with the giver');
select lives_ok(format('select public.hand_off_chore(%L, %L)', :'sam14', 'aaaaaaaa-0000-0000-0000-000000000072'), 'Handing a date to yourself is fine');
select is((select array[handed_from::text, reassigned::text] from pg_temp.turn(:'sam14')), array[null, 'false'], '...and changes nothing');

select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000073');
select results_eq(format('select handed_from, reassigned from public.chore_turns where id = %L', :'sam7'),
  $$ values ('aaaaaaaa-0000-0000-0000-000000000072'::uuid, true) $$, 'The receiver sees it, handed from the giver');
select results_eq($$ select title from public.chores order by title $$, array['Dishes', 'Trash'], 'The receiver now sees that chore');

-- Bo passes it on to Alex, and Alex gives it back to Sam.
select public.hand_off_chore(:'sam7', 'aaaaaaaa-0000-0000-0000-000000000071');
select is((select handed_from from pg_temp.turn(:'sam7')), 'aaaaaaaa-0000-0000-0000-000000000072'::uuid,
  'Passing it on keeps the first giver');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000071');
select public.hand_off_chore(:'sam7', 'aaaaaaaa-0000-0000-0000-000000000072');
select results_eq(format('select assignee_id, handed_from, reassigned from pg_temp.turn(%L)', :'sam7'),
  $$ values ('aaaaaaaa-0000-0000-0000-000000000072'::uuid, null::uuid, false) $$, 'Back with the first giver, it is no longer handed off');

-- Alex, an owner, can do all of it on anyone's turn.
select is((select count(*)::int from public.chore_turns), 18, 'An owner sees every turn');
select is((select count(*)::int from public.chores), 2, 'An owner sees every chore');
select public.complete_chore(:'sam0');
select is((select done_by from pg_temp.turn(:'sam0')), 'aaaaaaaa-0000-0000-0000-000000000072'::uuid, 'Finishing a finished turn changes nothing');
select lives_ok(format('select public.complete_chore(%L)', :'bo0'), 'An owner can finish someone else''s turn');
select is((select done_by from pg_temp.turn(:'bo0')), 'aaaaaaaa-0000-0000-0000-000000000071'::uuid, '...recorded as the owner');
select lives_ok(format('select public.reopen_chore(%L)', :'bo0'), 'An owner can reopen someone else''s turn');
select lives_ok(format('select public.hand_off_chore(%L, null)', :'bo0'), 'An owner can unassign a turn');
select results_eq(format('select assignee_id, handed_from, reassigned from pg_temp.turn(%L)', :'bo0'),
  $$ values (null::uuid, null::uuid, true) $$, 'An unassigned turn has no giver, and differs from the chore');
select public.hand_off_chore(:'sam21', 'aaaaaaaa-0000-0000-0000-000000000073');
select is((select handed_from from pg_temp.turn(:'sam21')), 'aaaaaaaa-0000-0000-0000-000000000072'::uuid, 'An owner can hand anyone''s turn on');
select lives_ok($$ delete from public.chores where id = 'dddddddd-0000-0000-0000-000000000072' $$, 'An owner can delete a chore');
select is((select count(*)::int from public.chore_turns where chore_id = 'dddddddd-0000-0000-0000-000000000072'), 0, '...and its turns go with it');

-- Kim, a stranger, sees and does nothing.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000074');
select is_empty($$ select id from public.chores $$, 'A stranger sees no chores');
select is_empty($$ select id from public.chore_turns $$, 'A stranger sees no turns');
select throws_ok(format('select public.complete_chore(%L)', :'sam14'), 'P0002', null, 'A stranger cannot finish a turn');
select throws_ok(format('select public.hand_off_chore(%L, %L)', :'sam14', 'aaaaaaaa-0000-0000-0000-000000000074'), 'P0002', null,
  'A stranger cannot take a turn');

-- Alex removes Sam: their chore and open dates are unassigned, and finished ones still show who did them.
-- One of Sam's dates was unassigned first, so it differs from the chore until Sam leaves.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000071');
select public.hand_off_chore(:'sam14', null);
select is((select reassigned from pg_temp.turn(:'sam14')), true, 'An unassigned date differs from the chore');
delete from public.building_members where building_id = 'bbbbbbbb-0000-0000-0000-000000000071' and user_id = 'aaaaaaaa-0000-0000-0000-000000000072';
select is((select assignee_id from public.chores where id = 'dddddddd-0000-0000-0000-000000000071'), null, 'Removing someone unassigns their chore');
select is_empty($$ select 1 from public.chore_turns where assignee_id = 'aaaaaaaa-0000-0000-0000-000000000072' $$, '...and their dates');
select is_empty($$ select 1 from public.chore_turns where done_at is null and reassigned <> (assignee_id is not null) $$,
  'Open dates are handed off exactly when they still have someone');
select is((select reassigned from pg_temp.turn(:'sam14')), false, 'Once the chore is unassigned too, that date matches it again');
select results_eq(format('select assignee_id, handed_from, reassigned from pg_temp.turn(%L)', :'sam21'),
  $$ values ('aaaaaaaa-0000-0000-0000-000000000073'::uuid, null::uuid, true) $$, 'A date they handed away stays, without them as the giver');
select is((select done_by from pg_temp.turn(:'sam0')), 'aaaaaaaa-0000-0000-0000-000000000072'::uuid, 'A finished date still shows who did it');

-- Deleting the building deletes its chores.
select lives_ok($$ delete from public.buildings where id = 'bbbbbbbb-0000-0000-0000-000000000071' $$, 'A building with chores can be deleted');
reset role;
select is((select count(*)::int from public.chores where building_id = 'bbbbbbbb-0000-0000-0000-000000000071'), 0, '...and its chores go with it');

select * from finish();
rollback;
