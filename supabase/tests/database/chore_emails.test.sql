-- Proves chore emails go to whoever has the date, once, on their own "today". Run with: npm run db:test
-- Everything happens inside one transaction and is rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

-- Keep real local data out of the results: only this test's people and dates.
update public.notification_settings set email_enabled = false;
delete from public.chore_turns;

-- Two time zones a day apart (26 hours), so one is always past midnight when the other isn't.
-- And one whose date is never UTC's date when this runs (now() is fixed for the transaction).
select (now() at time zone 'utc')::date as ut,
       (now() at time zone 'Pacific/Kiritimati')::date as ahead,
       (now() at time zone 'Etc/GMT+12')::date as behind,
       case when extract(hour from now() at time zone 'utc') >= 12 then 'Pacific/Kiritimati' else 'Etc/GMT+12' end as far
\gset
select (now() at time zone :'far')::date as ft \gset

-- Olive house: Olive and Kai own it. Sam, Bo, Cy, Una, Rex and Pia are members.
-- Mo flat: Mo owns it, Lu is a member. Neither has saved any settings.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000081', 'olive@test.dev', now(), '{"full_name": "Olive"}'),
  ('aaaaaaaa-0000-0000-0000-000000000082', 'sam@test.dev', now(), '{"full_name": "Sam"}'),
  ('aaaaaaaa-0000-0000-0000-000000000083', 'bo@test.dev', now(), '{"full_name": "Bo"}'),
  ('aaaaaaaa-0000-0000-0000-000000000084', 'cy@test.dev', now(), '{"full_name": "Cy"}'),
  ('aaaaaaaa-0000-0000-0000-000000000085', 'una@test.dev', null, '{"full_name": "Una"}'),
  ('aaaaaaaa-0000-0000-0000-000000000086', 'rex@test.dev', now(), '{"full_name": "Rex"}'),
  ('aaaaaaaa-0000-0000-0000-000000000087', 'kai@test.dev', now(), '{"full_name": "Kai"}'),
  ('aaaaaaaa-0000-0000-0000-000000000088', 'mo@test.dev', now(), '{"full_name": "Mo"}'),
  ('aaaaaaaa-0000-0000-0000-000000000089', 'lu@test.dev', now(), '{"full_name": "Lu"}'),
  ('aaaaaaaa-0000-0000-0000-000000000090', 'pia@test.dev', now(), '{"full_name": "Pia"}');

create function pg_temp.act_as(person uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', person, 'role', 'authenticated')::text, true);
$$;

select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000081');
insert into public.buildings (id, name, type) values ('bbbbbbbb-0000-0000-0000-000000000081', 'Olive house', 'house');
insert into public.spaces (id, building_id, name) values ('cccccccc-0000-0000-0000-000000000081', 'bbbbbbbb-0000-0000-0000-000000000081', 'Kitchen');
insert into public.items (id, building_id, space_id, name) values
  ('dddddddd-0000-0000-0000-000000000081', 'bbbbbbbb-0000-0000-0000-000000000081', 'cccccccc-0000-0000-0000-000000000081', 'Furnace');
-- Olive: building reminders off, chore emails left on, in UTC.
insert into public.notification_settings (time_zone) values ('UTC');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000088');
insert into public.buildings (id, name, type) values ('bbbbbbbb-0000-0000-0000-000000000088', 'Mo flat', 'house');

-- Owners can't add people directly, so the test adds them as the database owner.
reset role;
insert into public.building_members (building_id, user_id, role) values
  ('bbbbbbbb-0000-0000-0000-000000000081', 'aaaaaaaa-0000-0000-0000-000000000082', 'member'),
  ('bbbbbbbb-0000-0000-0000-000000000081', 'aaaaaaaa-0000-0000-0000-000000000083', 'member'),
  ('bbbbbbbb-0000-0000-0000-000000000081', 'aaaaaaaa-0000-0000-0000-000000000084', 'member'),
  ('bbbbbbbb-0000-0000-0000-000000000081', 'aaaaaaaa-0000-0000-0000-000000000085', 'member'),
  ('bbbbbbbb-0000-0000-0000-000000000081', 'aaaaaaaa-0000-0000-0000-000000000086', 'member'),
  ('bbbbbbbb-0000-0000-0000-000000000081', 'aaaaaaaa-0000-0000-0000-000000000087', 'owner'),
  ('bbbbbbbb-0000-0000-0000-000000000081', 'aaaaaaaa-0000-0000-0000-000000000090', 'member'),
  ('bbbbbbbb-0000-0000-0000-000000000088', 'aaaaaaaa-0000-0000-0000-000000000089', 'member');
-- Kai joined first, so Kai's time zone is the building's, though Olive's id sorts first.
update public.building_members set created_at = now() - interval '1 day'
where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' and user_id = 'aaaaaaaa-0000-0000-0000-000000000087';

-- Kai: building reminders on, in the far time zone.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000087');
insert into public.notification_settings (email_enabled, time_zone) values (true, :'far');
-- Sam: a member with building reminders on, behind midnight.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000082');
insert into public.notification_settings (email_enabled, time_zone) values (true, 'Etc/GMT+12');
-- Bo: building reminders on, chore emails off.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000083');
insert into public.notification_settings (email_enabled, chore_emails, time_zone) values (true, false, :'far');
select lives_ok($$ update public.notification_settings set chore_emails = true $$, 'People can turn chore emails on and off');
update public.notification_settings set chore_emails = false;
-- Pia: ahead of midnight.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000090');
insert into public.notification_settings (time_zone) values ('Pacific/Kiritimati');
-- Cy, Una, Rex, Mo and Lu have no settings at all.

-- Signed-in people can't run the query or fill dates.
select throws_ok($$ select * from public.reminders_due('today') $$, '42501', null,
  'Signed-in people cannot list everyone''s reminders');
select throws_ok($$ select public.fill_chore_turns() $$, '42501', null, 'Signed-in people cannot fill chore dates');

reset role;
select set_config('request.jwt.claims', null, true);

-- One chore with one date. Returns the date's id.
create function pg_temp.chore(building uuid, title text, assignee uuid, due date,
                              active boolean default true, done boolean default false, notes text default '')
returns uuid language plpgsql as $$
declare
  chore_id uuid := gen_random_uuid();
  turn_id uuid := gen_random_uuid();
begin
  insert into public.chores (id, building_id, title, notes, space_id, assignee_id, repeat, starts_on, active)
  values (chore_id, building, title, notes,
          case when building = 'bbbbbbbb-0000-0000-0000-000000000081' then 'cccccccc-0000-0000-0000-000000000081'::uuid end,
          assignee, '{"kind": "once"}', due, active);
  insert into public.chore_turns (id, chore_id, building_id, due_on, assignee_id, done_at, done_by)
  values (turn_id, chore_id, building, due, assignee, case when done then now() end, case when done then assignee end);
  return turn_id;
end;
$$;

select
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Bins', 'aaaaaaaa-0000-0000-0000-000000000082', :'behind', notes => 'Green bin too') as bins,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Sweep', 'aaaaaaaa-0000-0000-0000-000000000082', :'behind'::date - 3) as sweep,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Dishes', 'aaaaaaaa-0000-0000-0000-000000000082', :'behind', done => true) as dishes,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Nobody''s', null, :'behind') as nobodys,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Paused', 'aaaaaaaa-0000-0000-0000-000000000082', :'behind'::date - 1, active => false) as paused,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Later', 'aaaaaaaa-0000-0000-0000-000000000082', :'behind'::date + 3) as later,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Sam tomorrow', 'aaaaaaaa-0000-0000-0000-000000000082', :'ahead') as sam_ahead,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Pia today', 'aaaaaaaa-0000-0000-0000-000000000090', :'ahead') as pia_today,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Pia yesterday', 'aaaaaaaa-0000-0000-0000-000000000090', :'behind') as pia_behind,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Una''s', 'aaaaaaaa-0000-0000-0000-000000000085', :'ft') as unas,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Rex''s', 'aaaaaaaa-0000-0000-0000-000000000086', :'ft') as rexs,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Bo''s', 'aaaaaaaa-0000-0000-0000-000000000083', :'ft') as bos,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Olive''s', 'aaaaaaaa-0000-0000-0000-000000000081', :'ut') as olives,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Cy far', 'aaaaaaaa-0000-0000-0000-000000000084', :'ft') as cy_far,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000081', 'Cy utc', 'aaaaaaaa-0000-0000-0000-000000000084', :'ut') as cy_utc,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000088', 'Lu utc', 'aaaaaaaa-0000-0000-0000-000000000089', :'ut') as lu_utc,
  pg_temp.chore('bbbbbbbb-0000-0000-0000-000000000088', 'Lu far', 'aaaaaaaa-0000-0000-0000-000000000089', :'ft') as lu_far
\gset

-- Timers due on Kai's today and in 3 days, for building reminders.
insert into public.schedules (id, building_id, item_id, title, repeat, next_due_on) values
  ('eeeeeeee-0000-0000-0000-000000000081', 'bbbbbbbb-0000-0000-0000-000000000081', 'dddddddd-0000-0000-0000-000000000081',
   'Replace filter', '{"kind": "interval", "count": 3, "unit": "month"}', :'ft'),
  ('eeeeeeee-0000-0000-0000-000000000082', 'bbbbbbbb-0000-0000-0000-000000000081', 'dddddddd-0000-0000-0000-000000000081',
   'Clean burner', '{"kind": "interval", "count": 1, "unit": "year"}', :'ft'::date + 3);

-- Rex leaves: their date is unassigned.
delete from public.building_members where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' and user_id = 'aaaaaaaa-0000-0000-0000-000000000086';

set local role service_role;

-- Today: exactly these people, each about their own date.
select results_eq($$
  select email, kind, task from public.reminders_due('today') order by email, task
$$, $$
  values ('cy@test.dev', 'chore', 'Cy far'), ('kai@test.dev', 'schedule', 'Replace filter'), ('lu@test.dev', 'chore', 'Lu utc'),
         ('olive@test.dev', 'chore', 'Olive''s'), ('pia@test.dev', 'chore', 'Pia today'), ('sam@test.dev', 'chore', 'Bins')
$$, 'Today: each chore goes to its assignee only, and the timer to the owner with reminders on');
select results_eq($$
  select chore_turn_id, schedule_id, work_id, room, building, notes, role, days_until, item
  from public.reminders_due('today') where task = 'Bins'
$$, format($$
  values (%L::uuid, null::uuid, null::uuid, 'Kitchen', 'Olive house', 'Green bin too', 'member', 0, null::text)
$$, :'bins'), 'A chore carries its date''s id, room, building, notes and the person''s role');
select is((select role from public.reminders_due('today') where task = 'Olive''s'), 'owner',
  'An owner assigned to their own chore gets it, marked as an owner');
select is_empty($$ select 1 from public.reminders_due('today') where kind = 'chore' and email in ('kai@test.dev', 'olive@test.dev') and task not in ('Olive''s') $$,
  'Owners hear nothing about other people''s chores');
select is_empty($$ select 1 from public.reminders_due('today') where task = 'Dishes' union all select 1 from public.reminders_due('overdue') where task = 'Dishes' $$,
  'A done date sends nothing');
select is_empty($$ select 1 from public.reminders_due('today') where task = 'Nobody''s' $$, 'An unassigned date sends nothing');
select is_empty($$ select 1 from public.reminders_due('overdue') where task = 'Paused' $$, 'A paused chore sends nothing, even when overdue');
select is_empty($$ select 1 from public.reminders_due('today') where task = 'Rex''s' union all select 1 from public.reminders_due('today') where email = 'rex@test.dev' $$,
  'Someone who left the building gets nothing');
select is_empty($$ select 1 from public.reminders_due('today') where email = 'una@test.dev' $$, 'Someone without a confirmed email gets nothing');
select is_empty($$ select 1 from public.reminders_due('today') where email = 'bo@test.dev' union all select 1 from public.reminders_due('overdue') where email = 'bo@test.dev' $$,
  'Chore emails off, building reminders on: no chore emails (and a member gets no building reminders)');
select is((select count(*)::int from public.reminders_due('today') where email = 'cy@test.dev'), 1,
  'No settings row: chore emails still come');
select is_empty($$ select 1 from public.reminders_due('today') where kind = 'schedule' and email in ('sam@test.dev', 'olive@test.dev', 'cy@test.dev') $$,
  'Building reminders stay off for someone who never turned them on, and a member never gets them');

-- Time zones.
select is_empty($$ select 1 from public.reminders_due('today') where task = 'Sam tomorrow' union all select 1 from public.reminders_due('overdue') where task = 'Sam tomorrow' $$,
  'Behind midnight: a date that is already today further east is still to come');
select results_eq($$ select task, days_until from public.reminders_due('overdue') where email = 'pia@test.dev' $$,
  format($$ values ('Pia yesterday', %s) $$, :'behind'::date - :'ahead'::date),
  'Ahead of midnight: a date that is still today further west is overdue');
select is_empty($$ select 1 from public.reminders_due('today') where task = 'Cy utc' $$,
  'No time zone of their own: the building''s earliest owner''s, not UTC and not the first owner by id');
select is_empty($$ select 1 from public.reminders_due('today') where task = 'Lu far' $$,
  'No time zone anywhere in the building: UTC');

-- Overdue, and handing it over.
select results_eq($$ select email, task, days_until from public.reminders_due('overdue') where task = 'Sweep' $$,
  $$ values ('sam@test.dev', 'Sweep', -3) $$, 'Overdue: the assignee hears about a date gone overdue in the last 7 days');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000082');
select public.hand_off_chore(:'sweep', 'aaaaaaaa-0000-0000-0000-000000000084');
reset role;
select set_config('request.jwt.claims', null, true);
set local role service_role;
select results_eq($$ select email, task from public.reminders_due('overdue') where task = 'Sweep' $$,
  $$ values ('cy@test.dev', 'Sweep') $$, 'After a hand-off, the overdue email goes to the new person only');

-- No chore reminders a week ahead.
select is_empty($$ select 1 from public.reminders_due('7_days') where kind = 'chore' $$, '7 days: no chore reminders');
select results_eq($$ select email, task from public.reminders_due('7_days') $$, $$ values ('kai@test.dev', 'Clean burner') $$,
  '7 days: building reminders still come, to the owner only');

-- Once it's logged, it's not found again.
insert into public.notification_log (user_id, chore_turn_id, milestone, due_on, channel)
values ('aaaaaaaa-0000-0000-0000-000000000082', :'bins', 'today', :'behind', 'email');
select is_empty($$ select 1 from public.reminders_due('today') where task = 'Bins' $$, 'A chore email already sent is not found again');
select throws_ok(format($$
  insert into public.notification_log (user_id, chore_turn_id, milestone, due_on, channel)
  values ('aaaaaaaa-0000-0000-0000-000000000082', %L, 'today', %L, 'email')
$$, :'bins', :'behind'), '23505', null, 'The log refuses a second send of the same chore email');
select lives_ok(format($$
  insert into public.notification_log (user_id, chore_turn_id, milestone, due_on, channel)
  values ('aaaaaaaa-0000-0000-0000-000000000082', %L, 'overdue', %L, 'email')
$$, :'bins', :'behind'), 'The same date can still be logged once as overdue');
select throws_ok(format($$
  insert into public.notification_log (user_id, chore_turn_id, schedule_id, milestone, due_on, channel)
  values ('aaaaaaaa-0000-0000-0000-000000000082', %L, 'eeeeeeee-0000-0000-0000-000000000081', 'today', %L, 'email')
$$, :'bins', :'behind'), '23514', null, 'A log row is about one thing only');
select is_empty($$ select 1 from public.reminders_due('today') where email = 'sam@test.dev' $$, 'Sam has nothing else today');
select is((select count(*)::int from public.reminders_due('today') where email <> 'sam@test.dev'), 5, 'Everyone else still has theirs');

-- Schedules and work keep using their own key.
insert into public.notification_log (user_id, schedule_id, milestone, due_on, channel)
values ('aaaaaaaa-0000-0000-0000-000000000087', 'eeeeeeee-0000-0000-0000-000000000081', 'today', :'ft', 'email');
select is_empty($$ select 1 from public.reminders_due('today') where email = 'kai@test.dev' $$, 'A sent timer reminder is not found again');

-- Deleting a date deletes its log rows.
reset role;
delete from public.chore_turns where id = :'bins';
select is((select count(*)::int from public.notification_log where chore_turn_id = :'bins'), 0, 'Deleting a chore date deletes its log rows');

-- Chore emails off doesn't touch building reminders, and building reminders off doesn't touch chores.
update public.notification_settings set chore_emails = false where user_id = 'aaaaaaaa-0000-0000-0000-000000000087';
update public.notification_settings set email_enabled = false where user_id = 'aaaaaaaa-0000-0000-0000-000000000090';
set local role service_role;
select is((select count(*)::int from public.reminders_due('7_days') where email = 'kai@test.dev'), 1,
  'Turning chore emails off leaves building reminders on');
select is((select count(*)::int from public.reminders_due('today') where email = 'pia@test.dev'), 1,
  'Building reminders off leaves chore emails on');

select * from finish();
rollback;
