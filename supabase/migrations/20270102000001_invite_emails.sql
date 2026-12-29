-- Invite emails: creating an invite can email the person their link. The send-invite edge
-- function does the sending; these functions decide whether it may.
--
--   1. building_invites.emailed_at: when the link was last emailed, for the People tab.
--   2. public.invite_email_log: one row per invite email. Kept when the invite is cancelled or
--      used, so the limits below can't be reset by cancelling and inviting again.
--   3. public.claim_invite_email(): run as the signed-in person. Checks they own the building
--      and are within the limits, then claims the send. Returns what the email needs.
--   4. finish_invite_email() and release_invite_email(): server only. After sending, record it,
--      or free the claim so the person can try again.
--
-- Limits, because anyone can sign up and own a building: at most 50 invite emails per sender
-- per 24 hours, and one per address per building per minute.

-- 1. When the link was last emailed. Null: not emailed yet.
alter table public.building_invites add column emailed_at timestamptz;

-- 2. What was sent. No link to the invite row on purpose: cancelling it mustn't clear the log.
create table public.invite_email_log (
  id bigint generated always as identity primary key,
  sender_id uuid not null references auth.users (id) on delete cascade,
  building_id uuid not null,
  invite_id uuid not null,
  email text not null,
  -- The email service's id for the message, once it accepted it. Null while sending.
  provider_id text,
  claimed_at timestamptz not null default now()
);

create index invite_email_log_sender_idx on public.invite_email_log (sender_id, claimed_at);
create index invite_email_log_address_idx on public.invite_email_log (building_id, email, claimed_at);

-- Nobody reads or writes it directly; only the functions below.
alter table public.invite_email_log enable row level security;
revoke all on table public.invite_email_log from anon, authenticated;

create function private.max_invite_emails_per_day()
returns integer
language sql
immutable
set search_path = ''
as $$ select 50 $$;

-- 3. Claiming a send. Owners only, for an open invite. The address, role, token and names all
-- come from here, never from the caller. The sender's time zone is for the link's end date.
create function public.claim_invite_email(p_invite_id uuid)
returns table (
  claim_id bigint,
  invite_id uuid,
  email text,
  role public.member_role,
  token text,
  expires_at timestamptz,
  building_name text,
  inviter_name text,
  time_zone text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  invite public.building_invites;
  sent_today integer;
  new_claim bigint;
begin
  if me is null then
    raise exception 'Sign in to send invites.' using errcode = '42501', hint = 'not_owner';
  end if;

  select * into invite from public.building_invites i where i.id = p_invite_id;
  -- Someone who isn't an owner gets the same answer as for an invite that doesn't exist.
  if not found or not private.is_building_owner(invite.building_id) then
    raise exception 'That invite wasn''t found. It may have been used or cancelled.' using errcode = 'P0002', hint = 'invite_not_found';
  end if;
  if invite.expires_at <= now() then
    raise exception 'That invite''s link has expired. Make a new link.' using errcode = '22023', hint = 'invite_expired';
  end if;

  -- Two sends at once wait for each other here: first by sender, then by address. Always in
  -- this order, so they can't block each other forever.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('invite_email_sender:' || me::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('invite_email_address:' || invite.building_id::text || ':' || invite.email, 0));

  if exists (
    select 1 from public.invite_email_log l
    where l.building_id = invite.building_id and l.email = invite.email and l.claimed_at > now() - interval '1 minute'
  ) then
    raise exception 'An invite email just went to %. Wait a minute before sending another.', invite.email
      using errcode = '54000', hint = 'email_too_soon';
  end if;

  select count(*) into sent_today from public.invite_email_log l
  where l.sender_id = me and l.claimed_at > now() - interval '24 hours';
  if sent_today >= private.max_invite_emails_per_day() then
    raise exception 'You''ve sent % invite emails in the last 24 hours. Copy the link and send it yourself, or try again tomorrow.',
      private.max_invite_emails_per_day()
      using errcode = '54000', hint = 'email_limit_reached';
  end if;

  insert into public.invite_email_log (sender_id, building_id, invite_id, email)
  values (me, invite.building_id, invite.id, invite.email)
  returning id into new_claim;

  return query
  select new_claim, invite.id, invite.email, invite.role, invite.token, invite.expires_at, b.name,
         nullif(btrim(p.full_name), ''), coalesce(s.time_zone, 'UTC')
  from public.buildings b
  left join public.profiles p on p.id = invite.invited_by
  left join public.notification_settings s on s.user_id = me
  where b.id = invite.building_id;
end;
$$;

-- 4a. The email service accepted it: keep the claim and show the time on the invite. Returns
-- that time, or null if the invite is gone by now.
create function public.finish_invite_email(p_claim_id bigint, p_provider_id text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  claim public.invite_email_log;
  sent_at timestamptz := now();
begin
  update public.invite_email_log l set provider_id = p_provider_id
  where l.id = p_claim_id and l.provider_id is null
  returning * into claim;
  if not found then
    raise exception 'That send wasn''t found.' using errcode = 'P0002', hint = 'claim_not_found';
  end if;
  update public.building_invites i set emailed_at = sent_at where i.id = claim.invite_id;
  return case when found then sent_at end;
end;
$$;

-- 4b. Sending failed: free the claim, so it doesn't count and they can try again right away.
-- Only a claim that wasn't sent: a sent email always counts.
create function public.release_invite_email(p_claim_id bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.invite_email_log l where l.id = p_claim_id and l.provider_id is null;
$$;

-- 5. A new link starts with no email sent. Otherwise as before (20270101000001_invites.sql).
create or replace function public.renew_invite(p_invite_id uuid)
returns table (id uuid, email text, role public.member_role, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  update public.building_invites as i
  set token = private.new_invite_token(), expires_at = now() + interval '7 days', emailed_at = null
  where i.id = p_invite_id and private.is_building_owner(i.building_id)
  returning i.id, i.email, i.role, i.token, i.expires_at;
  -- Someone who isn't an owner gets the same answer as for an invite that doesn't exist.
  if not found then
    raise exception 'That invite wasn''t found. It may have been used or cancelled.' using errcode = 'P0002', hint = 'invite_not_found';
  end if;
end;
$$;

revoke execute on function private.max_invite_emails_per_day() from public, anon, authenticated;

revoke execute on function public.claim_invite_email(uuid), public.finish_invite_email(bigint, text),
  public.release_invite_email(bigint) from public, anon, authenticated;
grant execute on function public.claim_invite_email(uuid) to authenticated;
-- Only the edge function, with the secret key, records or frees a send. Otherwise someone could
-- free their own claims after sending and get around the limits.
grant execute on function public.finish_invite_email(bigint, text), public.release_invite_email(bigint) to service_role;
