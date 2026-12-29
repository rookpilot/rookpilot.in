-- Proves a building always keeps an owner. Run with: npm run db:test
-- Everything happens inside one transaction and is rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

-- Alex owns a house; Dee becomes a second owner later and Sam is a member. Robin owns another house alone.
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000051', 'alex@test.dev', '{"full_name": "Alex"}'),
  ('aaaaaaaa-0000-0000-0000-000000000052', 'sam@test.dev', '{"full_name": "Sam"}'),
  ('aaaaaaaa-0000-0000-0000-000000000053', 'dee@test.dev', '{"full_name": "Dee"}'),
  ('aaaaaaaa-0000-0000-0000-000000000054', 'robin@test.dev', '{"full_name": "Robin"}');

create function pg_temp.act_as(person uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', person, 'role', 'authenticated')::text, true);
$$;

select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000051');
insert into public.buildings (id, name, type) values ('bbbbbbbb-0000-0000-0000-000000000051', 'Alex house', 'house');
-- Owners can't add people directly, so the test adds them as the database owner.
reset role;
insert into public.building_members (building_id, user_id) values ('bbbbbbbb-0000-0000-0000-000000000051', 'aaaaaaaa-0000-0000-0000-000000000052');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000051');

-- With one owner, they can't leave, be demoted, or be removed.
select throws_ok($$
  delete from public.building_members where building_id = 'bbbbbbbb-0000-0000-0000-000000000051' and user_id = 'aaaaaaaa-0000-0000-0000-000000000051'
$$, 'P0001', 'A building needs at least one owner. Make someone else an owner first, or delete the building.',
  'The last owner cannot leave');
select throws_ok($$
  update public.building_members set role = 'member' where building_id = 'bbbbbbbb-0000-0000-0000-000000000051' and user_id = 'aaaaaaaa-0000-0000-0000-000000000051'
$$, 'P0001', null, 'The last owner cannot be demoted');
reset role;
select throws_ok($$
  delete from public.building_members where building_id = 'bbbbbbbb-0000-0000-0000-000000000051' and user_id = 'aaaaaaaa-0000-0000-0000-000000000051'
$$, 'P0001', null, 'The last owner cannot be removed, even by the server');

-- A member can still leave.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000052');
select isnt_empty($$
  delete from public.building_members where user_id = 'aaaaaaaa-0000-0000-0000-000000000052' returning user_id
$$, 'A member can leave');

-- With two owners, one can leave, and then the other is the last.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000051');
-- Owners can't add people directly, so the test adds them as the database owner.
reset role;
insert into public.building_members (building_id, user_id, role) values ('bbbbbbbb-0000-0000-0000-000000000051', 'aaaaaaaa-0000-0000-0000-000000000053', 'owner');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000051');
select lives_ok($$
  update public.building_members set role = 'member' where building_id = 'bbbbbbbb-0000-0000-0000-000000000051' and user_id = 'aaaaaaaa-0000-0000-0000-000000000053';
  update public.building_members set role = 'owner' where building_id = 'bbbbbbbb-0000-0000-0000-000000000051' and user_id = 'aaaaaaaa-0000-0000-0000-000000000053';
$$, 'With two owners, one can be demoted and made owner again');
select lives_ok($$
  delete from public.building_members where building_id = 'bbbbbbbb-0000-0000-0000-000000000051' and user_id = 'aaaaaaaa-0000-0000-0000-000000000051'
$$, 'With two owners, one can leave');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000053');
select throws_ok($$
  delete from public.building_members where building_id = 'bbbbbbbb-0000-0000-0000-000000000051' and user_id = 'aaaaaaaa-0000-0000-0000-000000000053'
$$, 'P0001', null, 'Then the one left is the last owner and cannot leave');

-- Deleting the building still removes everyone in it.
select lives_ok($$ delete from public.buildings where id = 'bbbbbbbb-0000-0000-0000-000000000051' $$, 'The last owner can delete the building');
reset role;
select is((select count(*)::int from public.building_members where building_id = 'bbbbbbbb-0000-0000-0000-000000000051'), 0,
  'Deleting the building removes its people');

-- Deleting the last owner's account still works.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000054');
insert into public.buildings (id, name, type) values ('bbbbbbbb-0000-0000-0000-000000000054', 'Robin house', 'house');
reset role;
select lives_ok($$ delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000054' $$, 'The last owner''s account can be deleted');
select is((select count(*)::int from public.building_members where user_id = 'aaaaaaaa-0000-0000-0000-000000000054'), 0,
  'Deleting the account removes their place in the building');

select * from finish();
rollback;
