-- Proves the People tab's rules: who sees emails, and who can add, change, or remove people.
-- Run with: npm run db:test. Everything happens inside one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

-- Alex owns a house with Sam (member) and Dee (member, made an owner later). Robin owns a cabin
-- alone, and Kim is in no building.
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000081', 'alex@test.dev', '{"full_name": "Alex"}'),
  ('aaaaaaaa-0000-0000-0000-000000000082', 'sam@test.dev', '{"full_name": "Sam"}'),
  ('aaaaaaaa-0000-0000-0000-000000000083', 'dee@test.dev', '{"full_name": "Dee"}'),
  ('aaaaaaaa-0000-0000-0000-000000000084', 'robin@test.dev', '{"full_name": "Robin"}'),
  ('aaaaaaaa-0000-0000-0000-000000000085', 'kim@test.dev', '{"full_name": "Kim"}');

create function pg_temp.act_as(person uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', person, 'role', 'authenticated')::text, true);
$$;

-- Creating a building still makes its creator the owner.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000081');
insert into public.buildings (id, name, type) values ('bbbbbbbb-0000-0000-0000-000000000081', 'Alex house', 'house');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000084');
select lives_ok($$
  select public.create_building(
    '{"id": "bbbbbbbb-0000-0000-0000-000000000084", "name": "Cabin", "type": "house"}'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb)
$$, 'Someone can still create a building');
select results_eq($$ select user_id, role::text from public.building_members where building_id = 'bbbbbbbb-0000-0000-0000-000000000084' $$,
  $$ values ('aaaaaaaa-0000-0000-0000-000000000084'::uuid, 'owner') $$, 'Its creator is its owner');
reset role;
select results_eq($$ select user_id, role::text from public.building_members where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' $$,
  $$ values ('aaaaaaaa-0000-0000-0000-000000000081'::uuid, 'owner') $$, 'A building inserted directly makes its creator the owner too');

-- Until invites exist, the test adds people as the database owner.
insert into public.building_members (building_id, user_id) values
  ('bbbbbbbb-0000-0000-0000-000000000081', 'aaaaaaaa-0000-0000-0000-000000000082'),
  ('bbbbbbbb-0000-0000-0000-000000000081', 'aaaaaaaa-0000-0000-0000-000000000083');

-- Emails: an owner gets the emails of their own building only.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000081');
select results_eq($$ select user_id, email from public.building_people_emails('bbbbbbbb-0000-0000-0000-000000000081') $$,
  $$ values ('aaaaaaaa-0000-0000-0000-000000000081'::uuid, 'alex@test.dev'),
            ('aaaaaaaa-0000-0000-0000-000000000082'::uuid, 'sam@test.dev'),
            ('aaaaaaaa-0000-0000-0000-000000000083'::uuid, 'dee@test.dev') $$,
  'An owner gets the emails of everyone in their building');
select is_empty($$ select * from public.building_people_emails('bbbbbbbb-0000-0000-0000-000000000084') $$,
  'An owner gets no emails for someone else''s building');

select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000082');
select is_empty($$ select * from public.building_people_emails('bbbbbbbb-0000-0000-0000-000000000081') $$,
  'A member gets no emails, not even in their own building');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000085');
select is_empty($$ select * from public.building_people_emails('bbbbbbbb-0000-0000-0000-000000000081') $$,
  'A stranger gets no emails');
reset role;
set local role anon;
select throws_ok($$ select * from public.building_people_emails('bbbbbbbb-0000-0000-0000-000000000081') $$,
  '42501', null, 'Someone signed out can''t call it');
reset role;

-- Nobody adds people directly: not an owner, not a stranger, not even into their own building.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000081');
select throws_ok($$
  insert into public.building_members (building_id, user_id) values ('bbbbbbbb-0000-0000-0000-000000000081', 'aaaaaaaa-0000-0000-0000-000000000085')
$$, '42501', null, 'An owner can''t add someone directly');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000085');
select throws_ok($$
  insert into public.building_members (building_id, user_id, role) values ('bbbbbbbb-0000-0000-0000-000000000081', 'aaaaaaaa-0000-0000-0000-000000000085', 'owner')
$$, '42501', null, 'A stranger can''t add themselves');

-- Only the role can change, so a row can't be moved to another person or building.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000081');
select throws_ok($$
  update public.building_members set user_id = 'aaaaaaaa-0000-0000-0000-000000000085'
  where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' and user_id = 'aaaaaaaa-0000-0000-0000-000000000082'
$$, '42501', null, 'An owner can''t change who a row is for');
select throws_ok($$
  update public.building_members set building_id = 'bbbbbbbb-0000-0000-0000-000000000084'
  where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' and user_id = 'aaaaaaaa-0000-0000-0000-000000000082'
$$, '42501', null, 'An owner can''t move someone to another building');

-- Members can't change roles or remove anyone.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000082');
select is_empty($$
  update public.building_members set role = 'owner'
  where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' and user_id = 'aaaaaaaa-0000-0000-0000-000000000082' returning user_id
$$, 'A member can''t make themselves an owner');
select is_empty($$
  delete from public.building_members
  where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' and user_id = 'aaaaaaaa-0000-0000-0000-000000000083' returning user_id
$$, 'A member can''t remove someone else');

-- Owners of another building can't either.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000084');
select is_empty($$
  update public.building_members set role = 'owner'
  where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' and user_id = 'aaaaaaaa-0000-0000-0000-000000000082' returning user_id
$$, 'An owner of another building can''t change roles here');
select is_empty($$
  delete from public.building_members
  where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' and user_id = 'aaaaaaaa-0000-0000-0000-000000000082' returning user_id
$$, 'An owner of another building can''t remove people here');

-- The only owner can't be demoted or removed.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000081');
select throws_ok($$
  update public.building_members set role = 'member'
  where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' and user_id = 'aaaaaaaa-0000-0000-0000-000000000081'
$$, 'P0001', 'A building needs at least one owner. Make someone else an owner first, or delete the building.',
  'The last owner can''t be made a member');

-- Alex makes Dee an owner, and Dee gets the emails.
select isnt_empty($$
  update public.building_members set role = 'owner'
  where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' and user_id = 'aaaaaaaa-0000-0000-0000-000000000083' returning user_id
$$, 'An owner can make someone an owner');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000083');
select is((select count(*)::int from public.building_people_emails('bbbbbbbb-0000-0000-0000-000000000081')), 3,
  'A new owner gets the emails');

-- Dee makes Alex a member, which is fine with two owners. Then Dee is the last owner.
select isnt_empty($$
  update public.building_members set role = 'member'
  where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' and user_id = 'aaaaaaaa-0000-0000-0000-000000000081' returning user_id
$$, 'An owner can make another owner a member');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000081');
select is_empty($$ select * from public.building_people_emails('bbbbbbbb-0000-0000-0000-000000000081') $$,
  'Once made a member, they no longer get emails');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000083');
select throws_ok($$
  delete from public.building_members
  where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' and user_id = 'aaaaaaaa-0000-0000-0000-000000000083'
$$, 'P0001', null, 'The last owner can''t be removed');

-- An owner removes a member.
select isnt_empty($$
  delete from public.building_members
  where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' and user_id = 'aaaaaaaa-0000-0000-0000-000000000082' returning user_id
$$, 'An owner can remove someone');
select results_eq($$ select user_id from public.building_members where building_id = 'bbbbbbbb-0000-0000-0000-000000000081' order by user_id $$,
  $$ values ('aaaaaaaa-0000-0000-0000-000000000081'::uuid), ('aaaaaaaa-0000-0000-0000-000000000083'::uuid) $$,
  'They are gone from the building');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000082');
select is_empty($$ select id from public.buildings where id = 'bbbbbbbb-0000-0000-0000-000000000081' $$,
  'Someone removed loses access right away');

select * from finish();
rollback;
