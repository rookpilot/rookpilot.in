-- Proves reminders go to the right people, once, at the right milestone. Run with: npm run db:test
-- Everything happens inside one transaction and is rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

-- Keep real local data out of the results: only this test's people get reminders.
update public.notification_settings set email_enabled = false;
-- Chore emails need no settings, so local chore dates are cleared too (chore_emails.test.sql covers them).
delete from public.chore_turns;

-- Alex owns a house with Sam as a second owner and Jo as a member. Kim is a stranger.
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000031', 'alex@test.dev', '{"full_name": "Alex"}'),
  ('aaaaaaaa-0000-0000-0000-000000000032', 'sam@test.dev', '{"full_name": "Sam"}'),
  ('aaaaaaaa-0000-0000-0000-000000000033', 'kim@test.dev', '{"full_name": "Kim"}'),
  ('aaaaaaaa-0000-0000-0000-000000000034', 'jo@test.dev', '{"full_name": "Jo"}');

create function pg_temp.act_as(person uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', person, 'role', 'authenticated')::text, true);
$$;

-- "Today" for Alex, who lives in Los Angeles.
create function pg_temp.la_today() returns date language sql as $$
  select (now() at time zone 'America/Los_Angeles')::date;
$$;

-- Alex's house, with a furnace in the basement and its tasks at different points.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000031');
insert into public.buildings (id, name, type) values ('bbbbbbbb-0000-0000-0000-000000000031', 'Alex house', 'house');
-- Owners can't add people directly, so the test adds them as the database owner.
reset role;
insert into public.building_members (building_id, user_id, role) values
  ('bbbbbbbb-0000-0000-0000-000000000031', 'aaaaaaaa-0000-0000-0000-000000000032', 'owner'),
  ('bbbbbbbb-0000-0000-0000-000000000031', 'aaaaaaaa-0000-0000-0000-000000000034', 'member');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000031');
insert into public.spaces (id, building_id, name) values ('cccccccc-0000-0000-0000-000000000031', 'bbbbbbbb-0000-0000-0000-000000000031', 'Basement');
insert into public.items (id, building_id, space_id, name) values
  ('dddddddd-0000-0000-0000-000000000031', 'bbbbbbbb-0000-0000-0000-000000000031', 'cccccccc-0000-0000-0000-000000000031', 'Furnace');
insert into public.schedules (id, building_id, item_id, title, repeat, next_due_on, active)
select id::uuid, 'bbbbbbbb-0000-0000-0000-000000000031', 'dddddddd-0000-0000-0000-000000000031', title,
       '{"kind": "interval", "count": 3, "unit": "month"}', pg_temp.la_today() + days, active
from (values
  ('eeeeeeee-0000-0000-0000-000000000001', 'Replace filter', 3, true),    -- due in 3 days
  ('eeeeeeee-0000-0000-0000-000000000002', 'Check pilot', 0, true),       -- due today
  ('eeeeeeee-0000-0000-0000-000000000003', 'Clean vents', -2, true),      -- 2 days overdue
  ('eeeeeeee-0000-0000-0000-000000000004', 'Old task', -10, true),        -- overdue too long ago
  ('eeeeeeee-0000-0000-0000-000000000005', 'Paused task', 3, false),      -- paused
  ('eeeeeeee-0000-0000-0000-000000000006', 'Far off', 20, true)           -- not close yet
) as t (id, title, days, active);

-- Settings: Alex wants everything, Sam only "due today", Kim and Jo everything (Kim has no buildings, Jo is only a member).
select lives_ok($$
  insert into public.notification_settings (email_enabled, time_zone) values (true, 'America/Los_Angeles')
$$, 'People can turn on their own reminders');
select is((select milestones from public.notification_settings), array['7_days', 'today', 'overdue'],
  'All three milestones are on by default');
select throws_ok($$ update public.notification_settings set time_zone = 'Mars/Olympus' $$, '23514', null,
  'An unknown time zone is refused');
select throws_ok($$ update public.notification_settings set milestones = '{weekly}' $$, '23514', null,
  'An unknown milestone is refused');

select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000032');
insert into public.notification_settings (email_enabled, milestones, time_zone) values (true, '{today}', 'America/Los_Angeles');
select is((select count(*)::int from public.notification_settings), 1, 'People only see their own settings');

select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000033');
insert into public.notification_settings (email_enabled) values (true);
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000034');
insert into public.notification_settings (email_enabled, time_zone) values (true, 'America/Los_Angeles');

-- Signed-in people can't run the query or write the log.
select throws_ok($$ select * from public.reminders_due('today') $$, '42501', null,
  'Signed-in people cannot list everyone''s reminders');
select throws_ok($$
  insert into public.notification_log (user_id, schedule_id, milestone, due_on, channel)
  values ('aaaaaaaa-0000-0000-0000-000000000033', 'eeeeeeee-0000-0000-0000-000000000001', 'today', current_date, 'email')
$$, '42501', null, 'Signed-in people cannot write the send log');

-- The server's view.
reset role;
select set_config('request.jwt.claims', null, true);
set local role service_role;

select results_eq($$
  select user_id, email, task, item, room, building, days_until, channels from public.reminders_due('7_days')
$$, $$
  values ('aaaaaaaa-0000-0000-0000-000000000031'::uuid, 'alex@test.dev', 'Replace filter', 'Furnace', 'Basement', 'Alex house', 3, array['email'])
$$, '7 days: tasks due within the week, with the real day count, for people who want it');
select results_eq($$
  select user_id, task from public.reminders_due('today') order by user_id
$$, $$
  values ('aaaaaaaa-0000-0000-0000-000000000031'::uuid, 'Check pilot'), ('aaaaaaaa-0000-0000-0000-000000000032'::uuid, 'Check pilot')
$$, 'Today: every owner of the building who wants it hears about tasks due today');
select results_eq($$
  select task, days_until from public.reminders_due('overdue')
$$, $$ values ('Clean vents', -2) $$, 'Overdue: only tasks that went overdue in the last week');
select is_empty($$ select 1 from public.reminders_due('7_days') where task in ('Paused task', 'Far off') $$,
  'Paused tasks and tasks far off are left out');
select is_empty($$ select 1 from public.reminders_due('today') where user_id = 'aaaaaaaa-0000-0000-0000-000000000033' $$,
  'People hear nothing about buildings they are not in');
select is_empty($$
  select 1 from public.reminders_due('7_days') where user_id = 'aaaaaaaa-0000-0000-0000-000000000034'
  union all select 1 from public.reminders_due('today') where user_id = 'aaaaaaaa-0000-0000-0000-000000000034'
  union all select 1 from public.reminders_due('overdue') where user_id = 'aaaaaaaa-0000-0000-0000-000000000034'
$$, 'A member hears nothing about the building''s timers');
select is_empty($$ select 1 from public.reminders_due('weekly') $$, 'An unknown milestone finds nothing');

-- Sending: the edge function claims a reminder by logging it first.
insert into public.notification_log (user_id, schedule_id, milestone, due_on, channel)
values ('aaaaaaaa-0000-0000-0000-000000000031', 'eeeeeeee-0000-0000-0000-000000000001', '7_days', pg_temp.la_today() + 3, 'email');
select is_empty($$ select 1 from public.reminders_due('7_days') $$, 'A reminder already sent is not found again');
select throws_ok($$
  insert into public.notification_log (user_id, schedule_id, milestone, due_on, channel)
  values ('aaaaaaaa-0000-0000-0000-000000000031', 'eeeeeeee-0000-0000-0000-000000000001', '7_days', pg_temp.la_today() + 3, 'email')
$$, '23505', null, 'The same reminder cannot be logged twice, so it cannot be sent twice');

-- Done early and due again later: a new due date starts a new cycle.
reset role;
update public.schedules set next_due_on = pg_temp.la_today() + 5 where id = 'eeeeeeee-0000-0000-0000-000000000001';
set local role service_role;
select results_eq($$ select task, days_until from public.reminders_due('7_days') $$, $$ values ('Replace filter', 5) $$,
  'A new due date gets its own reminder');

-- "Today" follows each person's own time zone.
reset role;
update public.notification_settings set time_zone = 'Pacific/Kiritimati' where user_id = 'aaaaaaaa-0000-0000-0000-000000000032';
insert into public.schedules (id, building_id, item_id, title, repeat, next_due_on)
values ('eeeeeeee-0000-0000-0000-000000000007', 'bbbbbbbb-0000-0000-0000-000000000031', 'dddddddd-0000-0000-0000-000000000031',
        'Kiritimati task', '{"kind": "interval", "count": 1, "unit": "year"}', (now() at time zone 'Pacific/Kiritimati')::date);
set local role service_role;
select set_eq($$
  select schedule_id from public.reminders_due('today') where user_id = 'aaaaaaaa-0000-0000-0000-000000000032'
$$, $$
  select id from public.schedules where active and next_due_on = (now() at time zone 'Pacific/Kiritimati')::date
$$, 'Today means the person''s own today');

-- Turning email off stops everything for that person.
reset role;
update public.notification_settings set email_enabled = false where user_id = 'aaaaaaaa-0000-0000-0000-000000000031';
set local role service_role;
select is_empty($$ select 1 from public.reminders_due('overdue') $$, 'Email off means no reminders');

-- People can see what they were sent, and only that.
reset role;
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000031');
select is((select count(*)::int from public.notification_log), 1, 'People see the reminders they were sent');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000032');
select is_empty($$ select 1 from public.notification_log $$, 'People cannot see reminders sent to others');

select * from finish();
rollback;
