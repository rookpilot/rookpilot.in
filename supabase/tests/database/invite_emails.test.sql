-- Proves the invite email rules: who can claim a send, the two limits, freeing a failed send,
-- and the emailed time on the invite. Run with: npm run db:test.
-- Everything happens inside one transaction and is rolled back, so now() never moves: older
-- sends are made by moving their time back. Sends at the same time are in lib/data/remote.db.test.ts.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

-- Alex owns a house with Sam (member) and Dee (owner). Kim is in no building.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-0000000000b1', 'alex@test.dev', now(), '{"full_name": "Alex"}'),
  ('aaaaaaaa-0000-0000-0000-0000000000b2', 'sam@test.dev', now(), '{"full_name": "Sam"}'),
  ('aaaaaaaa-0000-0000-0000-0000000000b3', 'dee@test.dev', now(), '{"full_name": "  "}'),
  ('aaaaaaaa-0000-0000-0000-0000000000b5', 'kim@test.dev', now(), '{"full_name": "Kim"}');

create function pg_temp.act_as(person uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', person, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.invite_id(address text) returns uuid language sql security definer as $$
  select id from public.building_invites where building_id = 'bbbbbbbb-0000-0000-0000-0000000000b1' and email = address;
$$;
create function pg_temp.emailed_at(address text) returns timestamptz language sql security definer as $$
  select emailed_at from public.building_invites where building_id = 'bbbbbbbb-0000-0000-0000-0000000000b1' and email = address;
$$;
-- Moves every send for an address back in time, as if it happened earlier.
create function pg_temp.age_sends(address text, age interval) returns void language sql security definer as $$
  update public.invite_email_log set claimed_at = claimed_at - age where email = address;
$$;
grant execute on function pg_temp.invite_id(text), pg_temp.emailed_at(text), pg_temp.age_sends(text, interval) to authenticated, anon;
create temp table claims (name text primary key, id bigint);
grant all on claims to authenticated, anon, service_role;

insert into public.buildings (id, name, type, created_by) values
  ('bbbbbbbb-0000-0000-0000-0000000000b1', 'Alex house', 'house', 'aaaaaaaa-0000-0000-0000-0000000000b1');
insert into public.building_members (building_id, user_id, role) values
  ('bbbbbbbb-0000-0000-0000-0000000000b1', 'aaaaaaaa-0000-0000-0000-0000000000b2', 'member'),
  ('bbbbbbbb-0000-0000-0000-0000000000b1', 'aaaaaaaa-0000-0000-0000-0000000000b3', 'owner');

select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000b1');
select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000b1', 'nia@test.dev', 'member');
select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000b1', 'old@test.dev', 'owner');
reset role;
update public.building_invites set expires_at = now() - interval '1 second' where email = 'old@test.dev';

-- Who can claim: owners only. Everyone else is told it wasn't found.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000b2');
select throws_ok(format('select public.claim_invite_email(%L)', pg_temp.invite_id('nia@test.dev')),
  'P0002', null, 'A member can''t send an invite email');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000b5');
select throws_ok(format('select public.claim_invite_email(%L)', pg_temp.invite_id('nia@test.dev')),
  'P0002', null, 'A stranger can''t send an invite email');
reset role;
set local role anon;
select throws_ok(format('select public.claim_invite_email(%L)', pg_temp.invite_id('nia@test.dev')),
  '42501', null, 'Someone signed out can''t send an invite email');
reset role;
select is((select count(*)::int from public.invite_email_log where building_id = 'bbbbbbbb-0000-0000-0000-0000000000b1'), 0, 'Nothing was claimed by them');

-- Only the server records or frees a send, and nobody reads the log directly.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000b1');
select throws_ok($$ select public.finish_invite_email(1, 'x') $$, '42501', null, 'An owner can''t mark a send as done');
select throws_ok($$ select public.release_invite_email(1) $$, '42501', null, 'An owner can''t free a claim');
select throws_ok($$ select * from public.invite_email_log $$, '42501', null, 'An owner can''t read the log');
select throws_ok($$ insert into public.invite_email_log (sender_id, building_id, invite_id, email)
                    values (auth.uid(), gen_random_uuid(), gen_random_uuid(), 'x@test.dev') $$,
  '42501', null, 'An owner can''t write the log');

-- Refused: an invite that doesn't exist or has expired.
select throws_ok($$ select public.claim_invite_email(gen_random_uuid()) $$,
  'P0002', 'That invite wasn''t found. It may have been used or cancelled.', 'A missing invite is refused');
select throws_ok(format('select public.claim_invite_email(%L)', pg_temp.invite_id('old@test.dev')),
  '22023', 'That invite''s link has expired. Make a new link.', 'An expired invite is refused');

-- An owner claims a send. Everything for the email comes from the database.
insert into claims select 'first', claim_id from public.claim_invite_email(pg_temp.invite_id('nia@test.dev'));
select is((select count(*)::int from claims where id is not null), 1, 'An owner claims a send');

-- One per address per building per minute, whoever sends it.
select throws_ok(format('select public.claim_invite_email(%L)', pg_temp.invite_id('nia@test.dev')),
  '54000', 'An invite email just went to nia@test.dev. Wait a minute before sending another.', 'The same address can''t be emailed twice in a minute');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000b3');
select throws_ok(format('select public.claim_invite_email(%L)', pg_temp.invite_id('nia@test.dev')),
  '54000', null, 'Nor by another owner of the building');

-- Cancelling and inviting again doesn't reset it.
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000b1');
select public.cancel_invite(pg_temp.invite_id('nia@test.dev'));
select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000b1', 'nia@test.dev', 'member');
select throws_ok(format('select public.claim_invite_email(%L)', pg_temp.invite_id('nia@test.dev')),
  '54000', null, 'Cancelling and inviting again still waits out the minute');
reset role;
select is((select count(*)::int from public.invite_email_log where building_id = 'bbbbbbbb-0000-0000-0000-0000000000b1'), 1, 'The cancelled invite''s send stays in the log');

-- A failed send frees its claim, so they can try again right away.
set local role service_role;
select lives_ok($$ select public.release_invite_email((select id from claims where name = 'first')) $$, 'The server frees a failed send');
reset role;
select is((select count(*)::int from public.invite_email_log where building_id = 'bbbbbbbb-0000-0000-0000-0000000000b1'), 0, 'The freed claim is gone');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000b1');
select results_eq(
  format($$ select email, role::text, length(token), building_name, inviter_name, time_zone from public.claim_invite_email(%L) $$,
    pg_temp.invite_id('nia@test.dev')),
  $$ values ('nia@test.dev', 'member', 43, 'Alex house', 'Alex', 'UTC') $$,
  'After a failed send it can be claimed again, and the address, role, token and names come from the database');
reset role;
insert into claims values ('second', (select max(id) from public.invite_email_log));
select is(pg_temp.emailed_at('nia@test.dev'), null, 'Not emailed until the send is done');

-- A finished send counts, can't be freed, and shows on the invite.
set local role service_role;
select is(public.finish_invite_email((select id from claims where name = 'second'), 'resend-id-1'), now(), 'The server records the send');
select throws_ok($$ select public.finish_invite_email((select id from claims where name = 'second'), 'again') $$,
  'P0002', null, 'A send is recorded only once');
select public.release_invite_email((select id from claims where name = 'second'));
reset role;
select is((select provider_id from public.invite_email_log where id = (select id from claims where name = 'second')), 'resend-id-1',
  'A sent email can''t be freed, so it always counts');
select is(pg_temp.emailed_at('nia@test.dev'), now(), 'The invite shows when it was emailed');

-- A deliberate resend after the minute goes through.
select pg_temp.age_sends('nia@test.dev', interval '61 seconds');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000b1');
select lives_ok(format('select public.claim_invite_email(%L)', pg_temp.invite_id('nia@test.dev')), 'A resend after a minute is allowed');

-- A new link starts with no email sent.
select public.renew_invite(pg_temp.invite_id('nia@test.dev'));
select is(pg_temp.emailed_at('nia@test.dev'), null, 'Making a new link clears the emailed time');

-- The inviter's name is left out when they haven't set one, and the sender's time zone is used.
reset role;
insert into public.notification_settings (user_id, time_zone) values ('aaaaaaaa-0000-0000-0000-0000000000b3', 'America/Chicago');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000b3');
select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000b1', 'zed@test.dev', 'owner');
select results_eq(format($$ select inviter_name, role::text, time_zone from public.claim_invite_email(%L) $$, pg_temp.invite_id('zed@test.dev')),
  $$ values (null::text, 'owner', 'America/Chicago') $$, 'No inviter name when it''s blank; the sender''s time zone');

-- At most 50 invite emails per sender per 24 hours, across all their buildings.
reset role;
insert into public.invite_email_log (sender_id, building_id, invite_id, email, provider_id, claimed_at)
select 'aaaaaaaa-0000-0000-0000-0000000000b1', gen_random_uuid(), gen_random_uuid(), 'p' || n || '@test.dev', 'id', now() - interval '1 hour'
from generate_series(1, 47) n;
-- Alex has 49 sends today (47 + nia's two), plus older ones that no longer count.
insert into public.invite_email_log (sender_id, building_id, invite_id, email, provider_id, claimed_at)
select 'aaaaaaaa-0000-0000-0000-0000000000b1', gen_random_uuid(), gen_random_uuid(), 'q' || n || '@test.dev', 'id', now() - interval '25 hours'
from generate_series(1, 10) n;
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000b1');
select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000b1', 'a50@test.dev', 'member');
select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000b1', 'a51@test.dev', 'member');
select lives_ok(format('select public.claim_invite_email(%L)', pg_temp.invite_id('a50@test.dev')), 'The 50th email today goes through');
select throws_ok(format('select public.claim_invite_email(%L)', pg_temp.invite_id('a51@test.dev')),
  '54000', 'You''ve sent 50 invite emails in the last 24 hours. Copy the link and send it yourself, or try again tomorrow.',
  'The 51st is refused');
select public.cancel_invite(pg_temp.invite_id('a50@test.dev'));
select throws_ok(format('select public.claim_invite_email(%L)', pg_temp.invite_id('a51@test.dev')),
  '54000', null, 'Cancelling an invite doesn''t give a send back');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000b3');
select public.create_invite('bbbbbbbb-0000-0000-0000-0000000000b1', 'dee1@test.dev', 'member');
select lives_ok(format('select public.claim_invite_email(%L)', pg_temp.invite_id('dee1@test.dev')),
  'The limit is per sender: another owner can still send');

-- A send whose claim failed doesn't count toward the 50.
reset role;
delete from public.invite_email_log where sender_id = 'aaaaaaaa-0000-0000-0000-0000000000b1' and email = 'p1@test.dev';
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-0000000000b1');
select lives_ok(format('select public.claim_invite_email(%L)', pg_temp.invite_id('a51@test.dev')), 'A freed send gives the room back');

-- Deleting the building doesn't clear the log either.
reset role;
delete from public.buildings where id = 'bbbbbbbb-0000-0000-0000-0000000000b1';
select is((select count(*)::int from public.invite_email_log where sender_id = 'aaaaaaaa-0000-0000-0000-0000000000b1'
           and claimed_at > now() - interval '24 hours'), 50, 'Deleting the building keeps the day''s sends');
select is((select count(*)::int from public.building_invites where building_id = 'bbbbbbbb-0000-0000-0000-0000000000b1'), 0, 'Its invites are gone');

-- The log keeps no tokens.
select hasnt_column('public', 'invite_email_log', 'token', 'The log doesn''t keep the link');
select col_is_null('public', 'building_invites', 'emailed_at', 'emailed_at may be empty');
select has_column('public', 'building_invites', 'emailed_at', 'Invites have an emailed time');

select * from finish();
rollback;
