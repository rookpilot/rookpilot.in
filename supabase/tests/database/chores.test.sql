-- Proves chore dates, repeat rules, and saving chores with their turns. Run with: npm run db:test
-- Everything happens inside one transaction and is rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(64);

-- Today, as the database sees it.
select (now() at time zone 'utc')::date as t \gset

-- 1. Dates a chore falls on.
select results_eq($$ select private.chore_dates('{"kind": "once"}', '2027-01-10', '2027-01-01', '2027-02-01') $$,
  $$ values ('2027-01-10'::date) $$, 'Once: just the start date');
select is_empty($$ select private.chore_dates('{"kind": "once"}', '2027-01-10', '2027-01-11', '2027-02-01') $$,
  'Once: nothing when the start date is outside the range');
select results_eq($$ select private.chore_dates('{"kind": "days", "count": 3}', '2027-01-01', '2027-01-01', '2027-01-10') $$,
  $$ values ('2027-01-01'::date), ('2027-01-04'), ('2027-01-07'), ('2027-01-10') $$, 'Every 3 days');
select results_eq($$
  select private.chore_dates('{"kind": "weekly", "count": 1, "weekdays": [3, 1]}', '2027-01-01', '2027-01-01', '2027-01-14')
$$, $$ values ('2027-01-04'::date), ('2027-01-06'), ('2027-01-11'), ('2027-01-13') $$, 'Weekly on Monday and Wednesday');
-- Starts on Wednesday Jan 6, so the weeks of Jan 3, Jan 17, and Jan 31 count; Sunday Jan 3 is before the start.
select results_eq($$
  select private.chore_dates('{"kind": "weekly", "count": 2, "weekdays": [0, 3]}', '2027-01-06', '2027-01-01', '2027-02-06')
$$, $$ values ('2027-01-06'::date), ('2027-01-17'), ('2027-01-20'), ('2027-01-31'), ('2027-02-03') $$,
  'Every 2 weeks, counted from the Sunday of the week it starts in');
select results_eq($$ select private.chore_dates('{"kind": "monthly", "day": 31}', '2027-01-15', '2027-01-01', '2027-05-31') $$,
  $$ values ('2027-01-31'::date), ('2027-02-28'), ('2027-03-31'), ('2027-04-30'), ('2027-05-31') $$,
  'Monthly on the 31st uses the last day of short months');
select results_eq($$ select private.chore_dates('{"kind": "days", "count": 3}', '2027-01-10', '2027-01-01', '2027-01-12') $$,
  $$ values ('2027-01-10'::date) $$, 'Nothing before the start date');

-- 2. Repeat values. The check is always true or false, never null.
select is(private.is_chore_repeat(r::jsonb), true, 'Allowed: ' || r) from (values
  ('{"kind": "once"}'), ('{"kind": "days", "count": 3}'), ('{"kind": "weekly", "count": 1, "weekdays": [0, 6]}'), ('{"kind": "monthly", "day": 31}')
) as v (r);
select is(private.is_chore_repeat(r::jsonb), false, 'Refused: ' || r) from (values
  ('{"kind": "yearly"}'),
  ('{"kind": "weekly", "count": 1, "weekdays": []}'),
  ('{"kind": "weekly", "count": 1, "weekdays": [7]}'),
  ('{"kind": "weekly", "count": 1, "weekdays": [1, 1]}'),
  ('{"kind": "weekly", "count": 1, "weekdays": [1.5]}'),
  ('{"kind": "weekly", "count": 1}'),
  ('{"kind": "days", "count": 0}'),
  ('{"kind": "days", "count": 100000}'),
  ('{"kind": "days", "count": "3"}'),
  ('{"kind": "days"}'),
  ('{"kind": "monthly", "day": 32}'),
  ('{"kind": "once", "count": 1}'),
  ('{"count": 3}'),
  ('[]'),
  ('null')
) as v (r);
select is(private.is_chore_repeat(null), false, 'Refused: a missing value');

-- 3. Saving chores. Alex owns two houses, Sam and Dee are members of the first, Kim is a stranger.
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000061', 'alex@test.dev', '{"full_name": "Alex"}'),
  ('aaaaaaaa-0000-0000-0000-000000000062', 'sam@test.dev', '{"full_name": "Sam"}'),
  ('aaaaaaaa-0000-0000-0000-000000000063', 'kim@test.dev', '{"full_name": "Kim"}'),
  ('aaaaaaaa-0000-0000-0000-000000000064', 'dee@test.dev', '{"full_name": "Dee"}');

create function pg_temp.act_as(person uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', person, 'role', 'authenticated')::text, true);
$$;

select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000061');
insert into public.buildings (id, name, type) values
  ('bbbbbbbb-0000-0000-0000-000000000061', 'Alex house', 'house'),
  ('bbbbbbbb-0000-0000-0000-000000000062', 'Cabin', 'house');
-- Owners can't add people directly, so the test adds them as the database owner.
reset role;
insert into public.building_members (building_id, user_id) values
  ('bbbbbbbb-0000-0000-0000-000000000061', 'aaaaaaaa-0000-0000-0000-000000000062'),
  ('bbbbbbbb-0000-0000-0000-000000000061', 'aaaaaaaa-0000-0000-0000-000000000064');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000061');
insert into public.spaces (id, building_id, name) values
  ('cccccccc-0000-0000-0000-000000000061', 'bbbbbbbb-0000-0000-0000-000000000061', 'Kitchen'),
  ('cccccccc-0000-0000-0000-000000000062', 'bbbbbbbb-0000-0000-0000-000000000062', 'Cabin porch');

-- A chore every day, for Alex.
create function pg_temp.daily(starts_on date, assignee uuid default 'aaaaaaaa-0000-0000-0000-000000000061', active boolean default true,
                              repeat jsonb default '{"kind": "days", "count": 1}') returns jsonb language sql as $$
  select jsonb_build_object('id', 'dddddddd-0000-0000-0000-000000000061', 'building_id', 'bbbbbbbb-0000-0000-0000-000000000061',
    'title', 'Dishes', 'space_id', 'cccccccc-0000-0000-0000-000000000061', 'assignee_id', assignee,
    'repeat', repeat, 'starts_on', starts_on, 'active', active);
$$;
create function pg_temp.turns(due_from date default '-infinity', done boolean default null)
returns table (due_on date, assignee_id uuid, reassigned boolean) language sql as $$
  select due_on, assignee_id, reassigned from public.chore_turns
  where chore_id = 'dddddddd-0000-0000-0000-000000000061' and due_on >= due_from and (done is null or (done_at is not null) = done)
  order by due_on;
$$;
-- The ids of its open dates from a day on that aren't handed off.
create function pg_temp.ids(due_from date) returns uuid[] language sql as $$
  select array(select id from public.chore_turns
    where chore_id = 'dddddddd-0000-0000-0000-000000000061' and due_on >= due_from and done_at is null and not reassigned order by due_on);
$$;
-- Another chore in Alex's house, and its open turns.
create function pg_temp.chore(id uuid, starts_on date, repeat jsonb, assignee uuid default 'aaaaaaaa-0000-0000-0000-000000000061') returns jsonb language sql as $$
  select jsonb_build_object('id', id, 'building_id', 'bbbbbbbb-0000-0000-0000-000000000061', 'title', 'Chore',
    'assignee_id', assignee, 'repeat', repeat, 'starts_on', starts_on);
$$;
create function pg_temp.open_turns(target uuid)
returns table (id uuid, due_on date, assignee_id uuid, handed_from uuid, reassigned boolean) language sql as $$
  select id, due_on, assignee_id, handed_from, reassigned from public.chore_turns where chore_id = target and done_at is null order by due_on;
$$;

select is(public.save_chore(pg_temp.daily(:'t'), :'t'), 'dddddddd-0000-0000-0000-000000000061'::uuid, 'An owner can save a chore');
select is((select count(*)::int from pg_temp.turns()), 57, 'Saving makes 8 weeks of turns, today through 56 days out');
select is((select max(due_on) from pg_temp.turns()), :'t'::date + 56, 'The last turn is 56 days out');

-- Editing only the words keeps every turn, so its id stays the same.
select pg_temp.ids(:'t') as ids_before \gset
select public.save_chore(pg_temp.daily(:'t') || '{"title": "Dishes and pans", "notes": "Hand wash the knives."}', :'t');
select is(pg_temp.ids(:'t'), :'ids_before'::uuid[], 'Editing only the title and notes keeps the same turns');

-- A turn from before today, one finished, and one handed to Sam.
reset role;
insert into public.chore_turns (chore_id, building_id, due_on, assignee_id)
values ('dddddddd-0000-0000-0000-000000000061', 'bbbbbbbb-0000-0000-0000-000000000061', :'t'::date - 3, 'aaaaaaaa-0000-0000-0000-000000000061');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000061');
select public.complete_chore((select id from public.chore_turns where due_on = :'t'::date + 1));
select public.hand_off_chore((select id from public.chore_turns where due_on = :'t'::date + 2), 'aaaaaaaa-0000-0000-0000-000000000062');

-- Changing the days to only the weekday of 4 days out.
select id as fits_id from public.chore_turns where chore_id = 'dddddddd-0000-0000-0000-000000000061' and due_on = :'t'::date + 4 \gset
select public.save_chore(pg_temp.daily(:'t', repeat => jsonb_build_object(
  'kind', 'weekly', 'count', 1, 'weekdays', jsonb_build_array(extract(dow from :'t'::date + 4)::int))), :'t');
select is((select count(*)::int from pg_temp.turns() where due_on in (:'t'::date - 3, :'t'::date + 1, :'t'::date + 2)), 3,
  'Changing the days keeps the past, finished, and handed-off turns');
select is_empty(format($$ select 1 from pg_temp.turns(%L, false) where extract(dow from due_on) <> extract(dow from %L::date + 4) and due_on <> %L::date + 2 $$,
  :'t', :'t', :'t'), 'The other open turns follow the new days');
select is((select count(*)::int from pg_temp.turns(:'t', false) where due_on <> :'t'::date + 2), 8,
  'One turn a week for the next 8 weeks');
select is((select id from public.chore_turns where chore_id = 'dddddddd-0000-0000-0000-000000000061' and due_on = :'t'::date + 4), :'fits_id'::uuid,
  'A date that still fits keeps its id');

-- Giving the chore to Sam changes the open turns only, and keeps their ids.
select pg_temp.ids(:'t') as ids_open \gset
select public.save_chore(pg_temp.daily(:'t', 'aaaaaaaa-0000-0000-0000-000000000062'), :'t');
select is((select assignee_id from pg_temp.turns(done => true)), 'aaaaaaaa-0000-0000-0000-000000000061'::uuid,
  'A finished turn keeps who it was for');
select is((select count(*)::int from pg_temp.turns(:'t', false) where assignee_id is distinct from 'aaaaaaaa-0000-0000-0000-000000000062'), 0,
  'Open turns from today on go to the new assignee');
select is((select reassigned from pg_temp.turns() where due_on = :'t'::date + 2), false,
  'A turn handed to Sam is no longer handed off once the chore is Sam''s');
select is((select assignee_id from pg_temp.turns() where due_on = :'t'::date - 3), 'aaaaaaaa-0000-0000-0000-000000000061'::uuid,
  'A past turn stays as it was');
select is((select count(*)::int from public.chore_turns where id = any (:'ids_open'::uuid[]) and assignee_id = 'aaaaaaaa-0000-0000-0000-000000000062'),
  8, 'The open dates keep their ids and go to Sam');

-- Pausing and resuming.
select public.save_chore(pg_temp.daily(:'t', active => false), :'t');
select is((select count(*)::int from pg_temp.turns(:'t', false)), 0, 'Pausing removes every open turn from today on');
select is((select count(*)::int from pg_temp.turns()), 2, 'Pausing keeps past and finished turns');
select public.save_chore(pg_temp.daily(:'t'), :'t');
select is((select count(*)::int from pg_temp.turns(:'t')), 57, 'Resuming brings the turns back');

-- A one-time chore that moves leaves nothing behind, and can be set in the past.
select public.save_chore(pg_temp.daily(:'t'::date + 5, repeat => '{"kind": "once"}'), :'t');
select results_eq($$ select due_on from pg_temp.turns(done => false) $$, format($$ values (%L::date + 5) $$, :'t'),
  'A one-time chore has one open turn');
select public.save_chore(pg_temp.daily(:'t'::date + 9, repeat => '{"kind": "once"}'), :'t');
select results_eq($$ select due_on from pg_temp.turns(done => false) $$, format($$ values (%L::date + 9) $$, :'t'),
  'Moving it leaves no turn on the old date');
select public.save_chore(pg_temp.daily(:'t'::date - 2, repeat => '{"kind": "once"}'), :'t');
select results_eq($$ select due_on from pg_temp.turns(done => false) $$, format($$ values (%L::date - 2) $$, :'t'),
  'A one-time chore can be set on a date that has passed');

-- A one-time chore only ever has one open turn, even after a hand-off.
select public.save_chore(pg_temp.chore('dddddddd-0000-0000-0000-000000000062', :'t'::date + 5, '{"kind": "once"}'), :'t');
select public.hand_off_chore((select id from public.chore_turns where chore_id = 'dddddddd-0000-0000-0000-000000000062'), 'aaaaaaaa-0000-0000-0000-000000000062');
select public.save_chore(pg_temp.chore('dddddddd-0000-0000-0000-000000000062', :'t'::date + 8, '{"kind": "once"}'), :'t');
select results_eq($$ select due_on, assignee_id, reassigned from pg_temp.open_turns('dddddddd-0000-0000-0000-000000000062') $$,
  format($$ values (%L::date + 8, 'aaaaaaaa-0000-0000-0000-000000000061'::uuid, false) $$, :'t'),
  'Moving a handed-off one-time chore leaves one open turn, for the chore''s person');
select id as once_id from public.chore_turns where chore_id = 'dddddddd-0000-0000-0000-000000000062' \gset
select public.hand_off_chore(:'once_id', 'aaaaaaaa-0000-0000-0000-000000000062');
select public.save_chore(pg_temp.chore('dddddddd-0000-0000-0000-000000000062', :'t'::date + 8, '{"kind": "once"}', 'aaaaaaaa-0000-0000-0000-000000000064'), :'t');
select results_eq($$ select id, assignee_id, handed_from, reassigned from pg_temp.open_turns('dddddddd-0000-0000-0000-000000000062') $$,
  format($$ values (%L::uuid, 'aaaaaaaa-0000-0000-0000-000000000064'::uuid, null::uuid, false) $$, :'once_id'),
  'A new assignee takes the one open turn over');
select public.hand_off_chore(:'once_id', 'aaaaaaaa-0000-0000-0000-000000000062');
select public.save_chore(pg_temp.chore('dddddddd-0000-0000-0000-000000000062', :'t'::date + 8, '{"kind": "once"}', 'aaaaaaaa-0000-0000-0000-000000000064')
  || '{"notes": "Use the blue bucket."}', :'t');
select results_eq($$ select id, assignee_id, handed_from, reassigned from pg_temp.open_turns('dddddddd-0000-0000-0000-000000000062') $$,
  format($$ values (%L::uuid, 'aaaaaaaa-0000-0000-0000-000000000062'::uuid, 'aaaaaaaa-0000-0000-0000-000000000064'::uuid, true) $$, :'once_id'),
  'Editing only the notes keeps the hand-off');

-- Weekly changed to one-time: one open turn, so overdue ones go too.
select public.save_chore(pg_temp.chore('dddddddd-0000-0000-0000-000000000063', :'t'::date - 5, '{"kind": "weekly", "count": 1, "weekdays": [0, 1, 2, 3, 4, 5, 6]}'), :'t');
reset role;
insert into public.chore_turns (chore_id, building_id, due_on, assignee_id)
values ('dddddddd-0000-0000-0000-000000000063', 'bbbbbbbb-0000-0000-0000-000000000061', :'t'::date - 2, 'aaaaaaaa-0000-0000-0000-000000000061');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000061');
select public.hand_off_chore((select id from public.chore_turns where chore_id = 'dddddddd-0000-0000-0000-000000000063' and due_on = :'t'::date + 1),
  'aaaaaaaa-0000-0000-0000-000000000062');
select public.save_chore(pg_temp.chore('dddddddd-0000-0000-0000-000000000063', :'t'::date + 3, '{"kind": "once"}'), :'t');
select results_eq($$ select due_on from pg_temp.open_turns('dddddddd-0000-0000-0000-000000000063') $$,
  format($$ values (%L::date + 3) $$, :'t'), 'Changing a weekly chore to one-time leaves one open turn, past and handed-off ones included');

-- Refused saves.
select throws_ok(format($$ select public.save_chore(pg_temp.daily(%L), %L::date - 3) $$, :'t', :'t'), '22023', null,
  'A stale date for today is refused');
select throws_ok(format($$ select public.save_chore(pg_temp.daily(%L) || '{"building_id": "bbbbbbbb-0000-0000-0000-000000000062", "space_id": null}', %L) $$, :'t', :'t'),
  '22023', 'A chore can''t move to another building.', 'A chore cannot move to another building');
select throws_ok(format($$ select public.save_chore(pg_temp.daily(%L, 'aaaaaaaa-0000-0000-0000-000000000063'), %L) $$, :'t', :'t'),
  '23503', null, 'Someone outside the building cannot be assigned');
select throws_ok(format($$ select public.save_chore(pg_temp.daily(%L) || '{"space_id": "cccccccc-0000-0000-0000-000000000062"}', %L) $$, :'t', :'t'),
  '23503', null, 'Another building''s room cannot be used');
select throws_ok(format($$ select public.save_chore(pg_temp.daily(%L) || '{"repeat": {"kind": "days", "count": 0}}', %L) $$, :'t', :'t'),
  '23514', null, 'A bad repeat is refused');
select throws_ok(format($$ select public.save_chore(pg_temp.daily(%L) - 'repeat', %L) $$, :'t', :'t'),
  '23502', null, 'A missing repeat is refused');
select throws_ok(format($$ select public.save_chore(pg_temp.daily(%L) || '{"title": " "}', %L) $$, :'t', :'t'),
  '23514', null, 'A blank title is refused');

-- Sam, a member, can't save chores, and Kim can't either.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000062');
select throws_ok(format($$ select public.save_chore(pg_temp.daily(%L), %L) $$, :'t', :'t'), 'P0002', null,
  'A member cannot change a chore');
select throws_ok(format($$ select public.save_chore(pg_temp.daily(%L) || '{"id": "dddddddd-0000-0000-0000-000000000069"}', %L) $$, :'t', :'t'),
  '42501', null, 'A member cannot add a chore');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000063');
select throws_ok(format($$ select public.save_chore(pg_temp.daily(%L) || '{"id": "dddddddd-0000-0000-0000-000000000069"}', %L) $$, :'t', :'t'),
  '42501', null, 'A stranger cannot add a chore');

-- 4. Filling turns: the server's daily run adds what's missing, once.
select throws_ok($$ select public.fill_chore_turns() $$, '42501', null, 'Signed-in people cannot fill turns');
reset role;
select set_config('request.jwt.claims', null, true);
delete from public.chore_turns where chore_id = 'dddddddd-0000-0000-0000-000000000061';
update public.chores set repeat = '{"kind": "days", "count": 1}', starts_on = :'t'::date - 10 where id = 'dddddddd-0000-0000-0000-000000000061';
set local role service_role;
select cmp_ok(public.fill_chore_turns(), '>=', 56, 'Filling adds the missing turns');
select is(public.fill_chore_turns(), 0, 'Filling again adds nothing');
reset role;
select results_eq($$ select count(*)::int, min(due_on), max(due_on) from pg_temp.turns() $$,
  format($$ values (56, %L::date + 1, %L::date + 56) $$, :'t', :'t'), 'Filling starts the day after the UTC date and goes 56 days out');

select * from finish();
rollback;
