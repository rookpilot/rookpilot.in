-- Proves the "who sees what" rules. Run with: npm run db:test
-- Everything happens inside one transaction and is rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(59);

-- Four people: Alex owns a house, Sam is added as a member, Dee as a second owner, Kim is a stranger.
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alex@test.dev', '{"full_name": "Alex"}'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'sam@test.dev', '{"full_name": "Sam"}'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'kim@test.dev', '{"full_name": "Kim"}'),
  ('aaaaaaaa-0000-0000-0000-000000000004', 'dee@test.dev', '{"full_name": "Dee"}');

-- Acts as one person for the statements that follow.
create function pg_temp.act_as(person uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', person, 'role', 'authenticated')::text, true);
$$;

select is((select full_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'Alex',
  'Signing up creates a profile with your name');

-- Alex creates a house and gets back the new row.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000001');
select lives_ok($$
  insert into public.buildings (id, name, type) values ('bbbbbbbb-0000-0000-0000-000000000001', 'Alex house', 'house') returning id
$$, 'Anyone signed in can create a building');
select is((select role::text from public.building_members where building_id = 'bbbbbbbb-0000-0000-0000-000000000001'
  and user_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'owner', 'The creator becomes its owner');
select lives_ok($$
  insert into public.spaces (id, building_id, name, kind) values ('cccccccc-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'Kitchen', 'kitchen');
  insert into public.items (id, building_id, space_id, name) values ('ffffffff-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'Sink');
  insert into public.schedules (id, building_id, item_id, title, repeat, next_due_on)
    values ('99999999-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'ffffffff-0000-0000-0000-000000000001', 'Clean trap', '{"kind": "interval", "count": 3, "unit": "month"}', current_date);
  insert into public.work (id, building_id, kind, title, status) values ('dddddddd-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'repair', 'Leak', 'open');
  insert into public.log_entries (id, building_id, item_id, title, done_on) values ('88888888-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'ffffffff-0000-0000-0000-000000000001', 'Cleaned trap', current_date);
  insert into public.attachments (id, building_id, storage_path, file_name) values ('77777777-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001/77777777-0000-0000-0000-000000000001/receipt.pdf', 'receipt.pdf');
  insert into public.contacts (id, name) values ('eeeeeeee-0000-0000-0000-000000000001', 'Pat the plumber'), ('eeeeeeee-0000-0000-0000-000000000002', 'Lee the roofer');
$$, 'The owner can add rooms, items, timers, repairs, history, files, and contacts');
select is((select owner_id from public.contacts where id = 'eeeeeeee-0000-0000-0000-000000000001'),
  'aaaaaaaa-0000-0000-0000-000000000001'::uuid, 'A new contact belongs to whoever added it');
select throws_ok($$
  insert into public.work (building_id, kind, title, status) values ('bbbbbbbb-0000-0000-0000-000000000001', 'repair', 'Bad status', 'idea')
$$, '23514', null, 'A repair cannot use a project status');

-- Sam isn't in the building yet: sees nothing and can't add anything.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000002');
select is_empty($$ select id from public.buildings $$, 'A stranger sees no buildings');
select is_empty($$ select id from public.spaces $$, 'A stranger sees no rooms');
select throws_ok($$
  insert into public.spaces (building_id, name) values ('bbbbbbbb-0000-0000-0000-000000000001', 'Sneaky room')
$$, '42501', null, 'A stranger cannot add rooms');
select throws_ok($$
  insert into public.building_members (building_id, user_id) values ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002')
$$, '42501', null, 'A stranger cannot add themselves to a building');

-- Alex adds Sam as a member and tags Pat on the repair and the history entry.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000001');
-- Owners can't add people directly, so the test adds them as the database owner.
reset role;
insert into public.building_members (building_id, user_id) values ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000001');
insert into public.work_contacts (work_id, contact_id) values ('dddddddd-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001');
insert into public.log_entry_contacts (log_entry_id, contact_id) values ('88888888-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001');

-- Files in storage: a receipt in the house's folder, and Pat's photo in Alex's folder.
reset role;
insert into storage.objects (bucket_id, name) values
  ('attachments', 'bbbbbbbb-0000-0000-0000-000000000001/77777777-0000-0000-0000-000000000001/receipt.pdf'),
  ('contact-photos', 'aaaaaaaa-0000-0000-0000-000000000001/eeeeeeee-0000-0000-0000-000000000001/photo.jpg');

-- Sam, a member, sees the building, its rooms, and who's in it.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000002');
select results_eq($$ select name from public.buildings $$, array['Alex house'], 'A member sees the building');
select results_eq($$ select name from public.spaces $$, array['Kitchen'], 'A member sees its rooms');
select results_eq($$ select full_name from public.profiles order by full_name $$, array['Alex', 'Sam'],
  'Members see the names of the people in the building');
select is((select count(*)::int from public.building_members), 2, 'A member sees who is in the building');

-- ...but can't change the building or its rooms.
select is_empty($$ update public.buildings set name = 'Sam house' where id = 'bbbbbbbb-0000-0000-0000-000000000001' returning id $$,
  'A member cannot edit the building');
select is_empty($$ delete from public.buildings where id = 'bbbbbbbb-0000-0000-0000-000000000001' returning id $$,
  'A member cannot delete the building');
select throws_ok($$ insert into public.spaces (building_id, name) values ('bbbbbbbb-0000-0000-0000-000000000001', 'Den') $$,
  '42501', null, 'A member cannot add rooms');
select is_empty($$ update public.spaces set name = 'Galley' where id = 'cccccccc-0000-0000-0000-000000000001' returning id $$,
  'A member cannot edit rooms');
select is_empty($$ delete from public.spaces where id = 'cccccccc-0000-0000-0000-000000000001' returning id $$,
  'A member cannot delete rooms');

-- Everything else is owner only: a member reads nothing and changes nothing.
select is_empty($$ select id from public.items $$, 'A member sees no items');
select throws_ok($$ insert into public.items (building_id, space_id, name) values ('bbbbbbbb-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'Tap') $$,
  '42501', null, 'A member cannot add items');
select is_empty($$ update public.items set name = 'Tap' returning id $$, 'A member cannot edit items');
select is_empty($$ delete from public.items returning id $$, 'A member cannot delete items');

select is_empty($$ select id from public.schedules $$, 'A member sees no timers');
select throws_ok($$
  insert into public.schedules (building_id, item_id, title, repeat, next_due_on)
  values ('bbbbbbbb-0000-0000-0000-000000000001', 'ffffffff-0000-0000-0000-000000000001', 'Sneaky', '{"kind": "interval", "count": 1, "unit": "year"}', current_date)
$$, '42501', null, 'A member cannot add timers');
select is_empty($$ update public.schedules set title = 'Sneaky' returning id $$, 'A member cannot edit timers');
select is_empty($$ delete from public.schedules returning id $$, 'A member cannot delete timers');

select is_empty($$ select id from public.work $$, 'A member sees no projects or repairs');
select throws_ok($$ insert into public.work (building_id, kind, title, status) values ('bbbbbbbb-0000-0000-0000-000000000001', 'repair', 'Sneaky', 'open') $$,
  '42501', null, 'A member cannot add projects or repairs');
select is_empty($$ update public.work set status = 'in_progress' returning id $$, 'A member cannot edit projects or repairs');
select is_empty($$ delete from public.work returning id $$, 'A member cannot delete projects or repairs');

select is_empty($$ select id from public.log_entries $$, 'A member sees no history');
select throws_ok($$
  insert into public.log_entries (building_id, item_id, title, done_on) values ('bbbbbbbb-0000-0000-0000-000000000001', 'ffffffff-0000-0000-0000-000000000001', 'Sneaky', current_date)
$$, '42501', null, 'A member cannot add history');
select is_empty($$ update public.log_entries set note = 'Sneaky' returning id $$, 'A member cannot edit history');
select is_empty($$ delete from public.log_entries returning id $$, 'A member cannot delete history');

select is_empty($$ select id from public.attachments $$, 'A member sees no file rows');
select throws_ok($$
  insert into public.attachments (building_id, storage_path, file_name) values ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001/x/sneaky.pdf', 'sneaky.pdf')
$$, '42501', null, 'A member cannot add file rows');
select is_empty($$ update public.attachments set file_name = 'sneaky.pdf' returning id $$, 'A member cannot edit file rows');
select is_empty($$ delete from public.attachments returning id $$, 'A member cannot delete file rows');

select is_empty($$ select work_id from public.work_contacts $$, 'A member sees no work tags');
select throws_ok($$ insert into public.work_contacts (work_id, contact_id) values ('dddddddd-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001') $$,
  '42501', null, 'A member cannot tag work');
select is_empty($$ delete from public.work_contacts returning work_id $$, 'A member cannot remove work tags');

select is_empty($$ select log_entry_id from public.log_entry_contacts $$, 'A member sees no history tags');
select throws_ok($$ insert into public.log_entry_contacts (log_entry_id, contact_id) values ('88888888-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001') $$,
  '42501', null, 'A member cannot tag history');
select is_empty($$ delete from public.log_entry_contacts returning log_entry_id $$, 'A member cannot remove history tags');

select is_empty($$ select id from public.contacts $$, 'A member sees none of the contacts tagged in the building');
select is_empty($$
  update public.contacts set name = 'Renamed' where id = 'eeeeeeee-0000-0000-0000-000000000001' returning id
$$, 'A member cannot edit someone else''s contact');
select is_empty($$ select name from storage.objects $$, 'A member sees no stored files or contact photos');

-- Alex makes Dee a second owner, who can do everything Alex can.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000001');
-- Owners can't add people directly, so the test adds them as the database owner.
reset role;
insert into public.building_members (building_id, user_id, role) values ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000004', 'owner');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000001');

select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000004');
select is(
  (select array[(select count(*) from public.items), (select count(*) from public.schedules), (select count(*) from public.work),
                (select count(*) from public.log_entries), (select count(*) from public.attachments),
                (select count(*) from public.work_contacts), (select count(*) from public.log_entry_contacts)]::int[]),
  array[1, 1, 1, 1, 1, 1, 1], 'A second owner sees the items, timers, work, history, files, and tags');
select results_eq($$ select name from public.contacts $$, array['Pat the plumber'],
  'An owner sees contacts tagged in the building, not the other owner''s whole list');
select results_eq($$ select name from storage.objects order by name $$,
  array['aaaaaaaa-0000-0000-0000-000000000001/eeeeeeee-0000-0000-0000-000000000001/photo.jpg',
        'bbbbbbbb-0000-0000-0000-000000000001/77777777-0000-0000-0000-000000000001/receipt.pdf'],
  'An owner sees the building''s files and the photos of contacts tagged there');
select isnt_empty($$ update public.buildings set name = 'Our house' where id = 'bbbbbbbb-0000-0000-0000-000000000001' returning id $$,
  'A second owner can edit the building');
select lives_ok($$
  insert into public.spaces (building_id, name) values ('bbbbbbbb-0000-0000-0000-000000000001', 'Den');
  update public.spaces set name = 'Galley' where id = 'cccccccc-0000-0000-0000-000000000001';
$$, 'A second owner can add and edit rooms');
select isnt_empty($$ update public.work set status = 'in_progress' where id = 'dddddddd-0000-0000-0000-000000000001' returning id $$,
  'A second owner can edit the building''s repairs');
select isnt_empty($$ delete from public.log_entry_contacts returning log_entry_id $$, 'A second owner can remove tags');
select lives_ok($$
  insert into public.items (building_id, space_id, name) values ('bbbbbbbb-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'Tap')
$$, 'A second owner can add items');

-- Kim is still a stranger to all of it.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000003');
select is_empty($$ select id from public.contacts $$, 'A stranger sees none of the tagged contacts');
select is_empty($$ select id from public.profiles where id <> 'aaaaaaaa-0000-0000-0000-000000000003' $$,
  'A stranger sees no one else''s profile');

-- Logged-out visitors can't read the tables at all.
reset role;
set local role anon;
select throws_ok($$ select id from public.buildings $$, '42501', null, 'Logged-out visitors cannot read buildings');

select * from finish();
rollback;
