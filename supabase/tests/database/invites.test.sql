-- Proves the invite rules: who can create, read, renew and cancel invites, who can join with
-- one, and what happens to invites when owners leave. Run with: npm run db:test.
-- Everything happens inside one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(74);

-- Alex owns a house with Sam (member) and Dee (owner). Robin owns a cabin. Kim is in no
-- building. Nia and Uma have new accounts: Nia's email is confirmed, Uma's isn't.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-0000000000a1', 'alex@test.dev', now(), '{"full_name": "Alex"}'),
  ('aaaaaaaa-0000-0000-0000-0000000000a2', 'sam@test.dev', now(), '{"full_name": "Sam"}'),
  ('aaaaaaaa-0000-0000-0000-0000000000a3', 'dee@test.dev', now(), '{"full_name": "Dee"}'),
  ('aaaaaaaa-0000-0000-0000-0000000000a4', 'robin@test.dev', now(), '{"full_name": "Robin"}'),
  ('aaaaaaaa-0000-0000-0000-0000000000a5', 'kim@test.dev', now(), '{"full_name": "Kim"}'),
  ('aaaaaaaa-0000-0000-0000-0000000000a6', 'Nia@Test.dev', now(), '{"full_name": "Nia"}'),
  ('aaaaaaaa-0000-0000-0000-0000000000a7', 'uma@test.dev', null, '{"full_name": "Uma"}');

create function pg_temp.act_as(person uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', person, 'role', 'authenticated')::text, true);
$$;

-- Reads a token as the database owner, so tests can use it as anyone.
create function pg_temp.token_for(building uuid, address text) returns text language sql security definer as $$
  select token from public.building_invites where building_id = building and email = address;
$$;
create function pg_temp.invite_id(building uuid, address text) returns uuid language sql security definer as $$
  select id from public.building_invites where building_id = building and email = address;
$$;
grant execute on function pg_temp.token_for(uuid, text), pg_temp.invite_id(uuid, text) to authenticated, anon;

insert into public.buildings (id, name, type, created_by, address_line1) values
  ('bbbbbbbb-0000-0000-0000-0000000000a1', 'Alex house', 'house', 'aaaaaaaa-0000-0000-0000-0000000000a1', '1 Secret St'),
  ('bbbbbbbb-0000-0000-0000-0000000000a4', 'Cabin', 'house', 'aaaaaaaa-0000-0000-0000-0000000000a4', '');
insert into public.building_members (building_id, user_id, role) values
  ('bbbbbbbb-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-0000000000a2', 'member'),
  ('bbbbbbbb-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-0000000000a3', 'owner');

-- Creating: owners only.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a2');
select throws_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a1', 'x@test.dev', 'member') $$,
  '42501', 'Only owners of the building can invite people.', 'A member can''t invite');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a5');
select throws_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a1', 'x@test.dev', 'member') $$,
  '42501', 'Only owners of the building can invite people.', 'A stranger can''t invite');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a4');
select throws_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a1', 'x@test.dev', 'owner') $$,
  '42501', 'Only owners of the building can invite people.', 'An owner of another building can''t invite here');
reset role;
set local role anon;
select throws_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a1', 'x@test.dev', 'member') $$,
  '42501', null, 'Someone signed out can''t invite');
reset role;

-- Clear, separate errors.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a1');
select throws_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a1', 'not an email', 'member') $$,
  '22023', 'Enter an email address like name@example.com.', 'An address that isn''t an email is refused');
select throws_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a1', '', 'member') $$,
  '22023', 'Enter an email address like name@example.com.', 'An empty address is refused');
select throws_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a1', '  SAM@test.DEV ', 'member') $$,
  '23505', 'They''re already in this building.', 'Someone already in the building can''t be invited, whatever the case');

select results_eq($$ select email, role::text, length(token), expires_at = now() + interval '7 days'
                     from public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a1', '  NIA@test.dev ', 'member') $$,
  $$ values ('nia@test.dev', 'member', 43, true) $$,
  'An owner invites someone: the email is trimmed and lowercase, the token long, and it lasts 7 days');
select throws_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev', 'owner') $$,
  '23505', 'They already have an invite. Copy its link from the list.', 'Someone with an open invite can''t be invited again');
select lives_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a1', 'uma@test.dev', 'owner') $$,
  'An owner invites someone else as an owner');
select isnt(pg_temp.token_for('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev'),
  pg_temp.token_for('bbbbbbbb-0000-0000-0000-0000000000a1', 'uma@test.dev'), 'Each invite has its own token');

-- Nobody changes invites directly, not even owners.
select throws_ok($$ insert into public.building_invites (building_id, email, token, invited_by)
                    values ('bbbbbbbb-0000-0000-0000-0000000000a1', 'y@test.dev', 'mine', 'aaaaaaaa-0000-0000-0000-0000000000a1') $$,
  '42501', null, 'An owner can''t insert an invite directly');
select throws_ok($$ update public.building_invites set role = 'owner' $$, '42501', null, 'An owner can''t change an invite directly');
select throws_ok($$ delete from public.building_invites $$, '42501', null, 'An owner can''t delete an invite directly');

-- Reading: owners of the building only.
select results_eq($$ select email from public.building_invites order by email $$,
  $$ values ('nia@test.dev'), ('uma@test.dev') $$, 'An owner sees their building''s invites');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a3');
select is((select count(*)::int from public.building_invites), 2, 'Another owner of the building sees them too');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a2');
select is_empty($$ select * from public.building_invites $$, 'A member sees no invites');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a4');
select is_empty($$ select * from public.building_invites $$, 'An owner of another building sees none');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a6');
select is_empty($$ select * from public.building_invites $$, 'The invited person can''t read the table either');
reset role;
set local role anon;
select throws_ok($$ select * from public.building_invites $$, '42501', null, 'Someone signed out can''t read invites');
reset role;

-- Renewing and cancelling: owners only. Everyone else is told it wasn't found.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a2');
select throws_ok(format('select public.renew_invite(%L)', pg_temp.invite_id('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev')),
  'P0002', null, 'A member can''t renew an invite');
select throws_ok(format('select public.cancel_invite(%L)', pg_temp.invite_id('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev')),
  'P0002', null, 'A member can''t cancel an invite');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a5');
select throws_ok(format('select public.renew_invite(%L)', pg_temp.invite_id('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev')),
  'P0002', null, 'A stranger can''t renew an invite');
select throws_ok(format('select public.cancel_invite(%L)', pg_temp.invite_id('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev')),
  'P0002', null, 'A stranger can''t cancel an invite');
reset role;
set local role anon;
select throws_ok(format('select public.renew_invite(%L)', pg_temp.invite_id('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev')),
  '42501', null, 'Someone signed out can''t renew');
select throws_ok(format('select public.cancel_invite(%L)', pg_temp.invite_id('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev')),
  '42501', null, 'Someone signed out can''t cancel');
reset role;
select is((select count(*)::int from public.building_invites where building_id = 'bbbbbbbb-0000-0000-0000-0000000000a1'), 2,
  'Both invites are still there');

-- What the join page sees: only the building's name, who invited, the email, the role, and
-- whether it expired. Nothing else, signed in or out.
create temp table old_token as select pg_temp.token_for('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev') as token;
grant select on old_token to anon, authenticated;
set local role anon;
select results_eq($$ select * from public.invite_details((select token from old_token)) $$,
  $$ values ('Alex house', 'Alex', 'nia@test.dev', 'member'::public.member_role, false, null::public.member_role) $$,
  'Someone signed out sees the building, inviter, email, role and that it''s open, and nothing more');
select is_empty($$ select * from public.invite_details('no-such-token') $$, 'An unknown token gives nothing');
select is_empty($$ select * from public.invite_details(null) $$, 'No token gives nothing');
reset role;
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a2');
select results_eq($$ select joined_as::text from public.invite_details((select token from old_token)) $$,
  $$ values ('member') $$, 'Someone already in the building is told their role there');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a5');
select results_eq($$ select joined_as from public.invite_details((select token from old_token)) $$,
  $$ values (null::public.member_role) $$, 'Someone not in the building is told nothing about it');

-- Renewing gives a new token and 7 more days; the old link stops working.
reset role;
update public.building_invites set expires_at = now() + interval '1 day' where email = 'nia@test.dev';
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a1');
select results_eq(format('select email, expires_at = now() + interval ''7 days'' from public.renew_invite(%L)',
                         pg_temp.invite_id('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev')),
  $$ values ('nia@test.dev', true) $$, 'An owner renews an invite for 7 more days');
select isnt(pg_temp.token_for('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev'), (select token from old_token),
  'Renewing makes a new token');
reset role;
set local role anon;
select is_empty($$ select * from public.invite_details((select token from old_token)) $$, 'The old link shows nothing');
reset role;
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a6');
select throws_ok($$ select public.accept_invite((select token from old_token)) $$,
  'P0002', null, 'The old link can''t be used to join');

-- Joining: signed in, with the invite's email, confirmed.
reset role;
set local role anon;
select throws_ok(format('select public.accept_invite(%L)', pg_temp.token_for('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev')),
  '42501', null, 'Someone signed out can''t join');
reset role;
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a5');
select throws_ok(format('select public.accept_invite(%L)', pg_temp.token_for('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev')),
  '42501', 'This invite is for another email address.', 'Someone with another email can''t join');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a7');
select throws_ok(format('select public.accept_invite(%L)', pg_temp.token_for('bbbbbbbb-0000-0000-0000-0000000000a1', 'uma@test.dev')),
  '42501', 'Confirm your email first.', 'Someone whose email isn''t confirmed can''t join');
select is(public.open_invite_for_me(), null, 'Nor do they get their open invite before confirming');
select throws_ok($$ select public.accept_invite('no-such-token') $$, 'P0002', null, 'An unknown token can''t be used to join');

-- Nia's email is Nia@Test.dev; the invite is for nia@test.dev. Case doesn't matter.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a6');
select is(public.open_invite_for_me(), pg_temp.token_for('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev'),
  'Someone confirmed gets their open invite''s token');
create temp table nia_token as select pg_temp.token_for('bbbbbbbb-0000-0000-0000-0000000000a1', 'nia@test.dev') as token;
grant select on nia_token to authenticated;
select results_eq($$ select building_id, role::text from public.accept_invite((select token from nia_token)) $$,
  $$ values ('bbbbbbbb-0000-0000-0000-0000000000a1'::uuid, 'member') $$, 'They join with the invite''s role');
select is((select role::text from public.building_members where building_id = 'bbbbbbbb-0000-0000-0000-0000000000a1'
            and user_id = 'aaaaaaaa-0000-0000-0000-0000000000a6'), 'member', 'They are in the building');
select is(public.open_invite_for_me(), null, 'They have no open invite left');
select throws_ok($$ select public.accept_invite((select token from nia_token)) $$,
  'P0002', null, 'A used link can''t be used again');
reset role;
select is((select count(*)::int from public.building_members where building_id = 'bbbbbbbb-0000-0000-0000-0000000000a1'
            and user_id = 'aaaaaaaa-0000-0000-0000-0000000000a6'), 1, 'They are in it once');
select is((select count(*)::int from public.building_invites where email = 'nia@test.dev'), 0, 'The invite is gone');

-- Expired invites can't be used, show as expired, and are replaced by a new invite.
update public.building_invites set expires_at = now() - interval '1 second' where email = 'uma@test.dev';
update auth.users set email_confirmed_at = now() where email = 'uma@test.dev';
set local role anon;
select results_eq(format('select expired from public.invite_details(%L)', pg_temp.token_for('bbbbbbbb-0000-0000-0000-0000000000a1', 'uma@test.dev')),
  $$ values (true) $$, 'An expired invite says so');
reset role;
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a7');
select throws_ok(format('select public.accept_invite(%L)', pg_temp.token_for('bbbbbbbb-0000-0000-0000-0000000000a1', 'uma@test.dev')),
  '22023', 'That invite has expired. Ask for a new link.', 'An expired link can''t be used to join');
select is(public.open_invite_for_me(), null, 'An expired invite isn''t offered after confirming');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a1');
select lives_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a1', 'uma@test.dev', 'member') $$,
  'An expired invite is replaced by a new one');
select results_eq($$ select role::text, expires_at > now() from public.building_invites where email = 'uma@test.dev' $$,
  $$ values ('member', true) $$, 'Only the new invite is left');

-- Cancelling: the link stops working.
create temp table uma_token as select pg_temp.token_for('bbbbbbbb-0000-0000-0000-0000000000a1', 'uma@test.dev') as token;
grant select on uma_token to authenticated;
select lives_ok(format('select public.cancel_invite(%L)', pg_temp.invite_id('bbbbbbbb-0000-0000-0000-0000000000a1', 'uma@test.dev')),
  'An owner cancels an invite');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a7');
select throws_ok($$ select public.accept_invite((select token from uma_token)) $$, 'P0002', null, 'A cancelled link can''t be used');

-- Someone already in the building only moves up. Robin invites Sam and Dee to the cabin, and
-- they're added there (as a second invite or account would) before they accept.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a4');
select lives_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a4', 'sam@test.dev', 'owner') $$, 'Robin invites Sam as an owner');
select lives_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a4', 'dee@test.dev', 'member') $$, 'Robin invites Dee as a member');
reset role;
insert into public.building_members (building_id, user_id, role) values
  ('bbbbbbbb-0000-0000-0000-0000000000a4', 'aaaaaaaa-0000-0000-0000-0000000000a2', 'member'),
  ('bbbbbbbb-0000-0000-0000-0000000000a4', 'aaaaaaaa-0000-0000-0000-0000000000a3', 'owner');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a2');
select results_eq(format('select role::text from public.accept_invite(%L)', pg_temp.token_for('bbbbbbbb-0000-0000-0000-0000000000a4', 'sam@test.dev')),
  $$ values ('owner') $$, 'A member with an owner invite becomes an owner');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a3');
select results_eq(format('select role::text from public.accept_invite(%L)', pg_temp.token_for('bbbbbbbb-0000-0000-0000-0000000000a4', 'dee@test.dev')),
  $$ values ('owner') $$, 'An owner with a member invite stays an owner');

select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a2');
select lives_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a4', 'sam-other@test.dev', 'owner') $$, 'Sam, now a cabin owner, invites another address');

-- At most 50 open invites per building: Sam's and 49 more.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a4');
select lives_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a4', 'guest' || n || '@test.dev', 'member')
                   from generate_series(1, 49) n $$, 'A building can have 50 open invites');
select throws_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a4', 'one-more@test.dev', 'member') $$,
  '54000', null, 'But not 51');
reset role;
update public.building_invites set expires_at = now() - interval '1 second' where email = 'guest1@test.dev';
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a4');
select lives_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a4', 'one-more@test.dev', 'member') $$,
  'Expired invites don''t count');

-- An owner removed or made a member loses the invites they made there. Others' invites stay.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a3');
select lives_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a1', 'dee-other@test.dev', 'owner') $$, 'Dee invites another address');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a1');
select lives_ok($$ select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000a1', 'alex-guest@test.dev', 'member') $$, 'Alex invites someone');
select isnt_empty($$ update public.building_members set role = 'member'
                     where building_id = 'bbbbbbbb-0000-0000-0000-0000000000a1' and user_id = 'aaaaaaaa-0000-0000-0000-0000000000a3' returning user_id $$,
  'Alex makes Dee a member');
reset role;
select is((select count(*)::int from public.building_invites where email = 'dee-other@test.dev'), 0, 'Dee''s invite is gone');
select is((select count(*)::int from public.building_invites where email = 'alex-guest@test.dev'), 1, 'Alex''s invite stays');

select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000a4');
select isnt_empty($$ delete from public.building_members
                     where building_id = 'bbbbbbbb-0000-0000-0000-0000000000a4' and user_id = 'aaaaaaaa-0000-0000-0000-0000000000a2' returning user_id $$,
  'Robin removes Sam');
reset role;
select is((select count(*)::int from public.building_invites where email = 'sam-other@test.dev'), 0, 'Sam''s invite is gone');
select is((select count(*)::int from public.building_invites where building_id = 'bbbbbbbb-0000-0000-0000-0000000000a4' and invited_by = 'aaaaaaaa-0000-0000-0000-0000000000a4'), 50,
  'Robin''s invites stay');

-- Deleting the building or the inviter's account deletes their invites.
delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-0000000000a1';
select is((select count(*)::int from public.building_invites where email = 'alex-guest@test.dev'), 0, 'Deleting the inviter''s account deletes their invites');
delete from public.buildings where id = 'bbbbbbbb-0000-0000-0000-0000000000a4';
select is((select count(*)::int from public.building_invites where building_id = 'bbbbbbbb-0000-0000-0000-0000000000a4'), 0, 'Deleting the building deletes its invites');

-- Emails are always stored clean.
select throws_ok($$ insert into public.building_invites (building_id, email, token, invited_by)
                    values ('bbbbbbbb-0000-0000-0000-0000000000a1', ' Mixed@Test.dev', 't', 'aaaaaaaa-0000-0000-0000-0000000000a3') $$,
  '23514', null, 'An email that isn''t trimmed and lowercase can''t be stored');

select * from finish();
rollback;
