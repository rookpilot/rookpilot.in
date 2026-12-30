-- Proves projects and repairs get reminders only while there's work left. Run with: npm run db:test
-- Everything happens inside one transaction and is rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

-- Keep real local data out of the results: only this test's people get reminders.
update public.notification_settings set email_enabled = false;
-- Chore emails need no settings, so local chore dates are cleared too (chore_emails.test.sql covers them).
delete from public.chore_turns;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000041', 'robin@test.dev', '{"full_name": "Robin"}'),
  ('aaaaaaaa-0000-0000-0000-000000000042', 'casey@test.dev', '{"full_name": "Casey"}');

create function pg_temp.act_as(person uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', person, 'role', 'authenticated')::text, true);
$$;

create function pg_temp.today() returns date language sql as $$
  select (now() at time zone 'America/Chicago')::date;
$$;

select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000041');
insert into public.buildings (id, name, type) values ('bbbbbbbb-0000-0000-0000-000000000041', 'Robin house', 'house');
insert into public.spaces (id, building_id, name) values ('cccccccc-0000-0000-0000-000000000041', 'bbbbbbbb-0000-0000-0000-000000000041', 'Kitchen');
insert into public.items (id, building_id, space_id, name) values
  ('dddddddd-0000-0000-0000-000000000041', 'bbbbbbbb-0000-0000-0000-000000000041', 'cccccccc-0000-0000-0000-000000000041', 'Sink');
insert into public.notification_settings (email_enabled, time_zone) values (true, 'America/Chicago');
-- Casey is a member with reminders on, so hears about none of this.
-- Owners can't add people directly, so the test adds them as the database owner.
reset role;
insert into public.building_members (building_id, user_id) values ('bbbbbbbb-0000-0000-0000-000000000041', 'aaaaaaaa-0000-0000-0000-000000000042');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000042');
insert into public.notification_settings (email_enabled, time_zone) values (true, 'America/Chicago');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000041');

insert into public.work (id, building_id, kind, title, status, planned_on, space_id, item_id)
select id::uuid, 'bbbbbbbb-0000-0000-0000-000000000041', kind::public.work_kind, title, status::public.work_status,
       pg_temp.today() + days, space_id::uuid, item_id::uuid
from (values
  ('ffffffff-0000-0000-0000-000000000001', 'project', 'Paint kitchen', 'in_progress', 0, 'cccccccc-0000-0000-0000-000000000041', null),
  ('ffffffff-0000-0000-0000-000000000002', 'project', 'Deck idea', 'idea', 0, null, null),
  ('ffffffff-0000-0000-0000-000000000003', 'project', 'Garden plan', 'planning', 0, null, null),
  ('ffffffff-0000-0000-0000-000000000004', 'project', 'Finished shed', 'done', 0, null, null),
  ('ffffffff-0000-0000-0000-000000000005', 'repair', 'Leaky sink', 'open', 0, null, 'dddddddd-0000-0000-0000-000000000041'),
  ('ffffffff-0000-0000-0000-000000000006', 'repair', 'Squeaky door', 'in_progress', 4, null, null),
  ('ffffffff-0000-0000-0000-000000000007', 'repair', 'Fixed window', 'fixed', 0, null, null),
  ('ffffffff-0000-0000-0000-000000000008', 'repair', 'Late gutter', 'open', -3, null, null)
) as t (id, kind, title, status, days, space_id, item_id);
insert into public.work (building_id, kind, title, status) values
  ('bbbbbbbb-0000-0000-0000-000000000041', 'repair', 'No date yet', 'open');

reset role;
select set_config('request.jwt.claims', null, true);
set local role service_role;

select results_eq($$
  select kind, task, item, room, building from public.reminders_due('today')
$$, $$
  values ('repair', 'Leaky sink', 'Sink', 'Kitchen', 'Robin house'), ('project', 'Paint kitchen', null, 'Kitchen', 'Robin house')
$$, 'Today: in-progress projects and open repairs, with the room from the work or its item');
select is_empty($$
  select 1 from public.reminders_due('today') where user_id = 'aaaaaaaa-0000-0000-0000-000000000042'
  union all select 1 from public.reminders_due('7_days') where user_id = 'aaaaaaaa-0000-0000-0000-000000000042'
  union all select 1 from public.reminders_due('overdue') where user_id = 'aaaaaaaa-0000-0000-0000-000000000042'
$$, 'A member hears nothing about the building''s projects and repairs');
select is_empty($$ select 1 from public.reminders_due('today') where task in ('Deck idea', 'Garden plan') $$,
  'Ideas and plans get no reminders');
select is_empty($$ select 1 from public.reminders_due('today') where task in ('Finished shed', 'Fixed window') $$,
  'Done projects and fixed repairs get no reminders');
select results_eq($$ select kind, task, days_until from public.reminders_due('7_days') $$,
  $$ values ('repair', 'Squeaky door', 4) $$, '7 days: an in-progress repair coming up');
select results_eq($$ select task, days_until from public.reminders_due('overdue') $$,
  $$ values ('Late gutter', -3) $$, 'Overdue: an open repair past its date');
select is((select count(*)::int from public.reminders_due('today') where schedule_id is null and work_id is not null), 2,
  'Work reminders carry the work id, not a schedule id');

-- Sending one claims it, and only that one.
insert into public.notification_log (user_id, work_id, milestone, due_on, channel)
values ('aaaaaaaa-0000-0000-0000-000000000041', 'ffffffff-0000-0000-0000-000000000001', 'today', pg_temp.today(), 'email');
select results_eq($$ select task from public.reminders_due('today') $$, $$ values ('Leaky sink') $$,
  'A sent work reminder is not found again');
select throws_ok($$
  insert into public.notification_log (user_id, work_id, milestone, due_on, channel)
  values ('aaaaaaaa-0000-0000-0000-000000000041', 'ffffffff-0000-0000-0000-000000000001', 'today', pg_temp.today(), 'email')
$$, '23505', null, 'The same work reminder cannot be logged twice');
select throws_ok($$
  insert into public.notification_log (user_id, milestone, due_on, channel)
  values ('aaaaaaaa-0000-0000-0000-000000000041', 'today', pg_temp.today(), 'email')
$$, '23514', null, 'A log row must be about a schedule or a piece of work');

-- Fixing a repair stops its reminders.
reset role;
update public.work set status = 'fixed' where id = 'ffffffff-0000-0000-0000-000000000005';
set local role service_role;
select is_empty($$ select 1 from public.reminders_due('today') $$,
  'Changing the status stops reminders');

select * from finish();
rollback;
