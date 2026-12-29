-- Invites: an owner invites someone by email as a member or an owner, copies the link, and sends
-- it themselves. The person signs up or logs in with that email and joins.
--
-- Everything goes through the functions below. Signed-in people can only read the invites of
-- buildings they own; nobody inserts, changes or deletes them directly. create_invite is the
-- one way to make an invite, for the People tab now and for chat, onboarding and emails later.
--
-- Each function's errors carry a short key in `hint` (like 'already_member'), so the app can
-- tell them apart without matching on the wording.

-- 1. The table. One invite per email per building: an expired one is replaced by a new invite.
create table public.building_invites (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  -- Always stored trimmed and lowercase, so lookups can compare it directly.
  email text not null check (email = lower(btrim(email)) and email <> ''),
  role public.member_role not null default 'member',
  -- Kept as it is, not hashed, so an owner can copy the link again later. The token alone gives
  -- nothing: joining also needs a signed-in account with this email, confirmed.
  token text not null unique,
  invited_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  unique (building_id, email)
);

create index building_invites_email_idx on public.building_invites (email);
create index building_invites_invited_by_idx on public.building_invites (invited_by);

alter table public.building_invites enable row level security;
revoke all on table public.building_invites from anon, authenticated;
grant select on table public.building_invites to authenticated;

create policy "Owners see their buildings' invites"
  on public.building_invites for select to authenticated
  using (private.is_building_owner(building_id));

-- How many open invites a building can have at once.
create function private.max_open_invites()
returns integer
language sql
immutable
set search_path = ''
as $$ select 50 $$;

-- A long random token for the link: 32 random bytes, written URL-safe (43 characters).
create function private.new_invite_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
$$;

-- The same check as the app's: something@something.something, no spaces, at most 254 characters.
create function private.is_valid_email(value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select value is not null and length(value) <= 254 and value ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$';
$$;

-- 2. Creating an invite. Owners only. Returns the new invite, with its token for the link.
create function public.create_invite(p_building_id uuid, p_email text, p_role public.member_role default 'member')
returns table (id uuid, email text, role public.member_role, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  clean text := lower(btrim(coalesce(p_email, '')));
  open_count integer;
begin
  if me is null then
    raise exception 'Sign in to invite people.' using errcode = '42501', hint = 'not_owner';
  end if;
  if p_building_id is null or not private.is_building_owner(p_building_id) then
    raise exception 'Only owners of the building can invite people.' using errcode = '42501', hint = 'not_owner';
  end if;
  if not private.is_valid_email(clean) then
    raise exception 'Enter an email address like name@example.com.' using errcode = '22023', hint = 'invalid_email';
  end if;

  -- Lock the building, so two invites made at once are checked one after the other.
  perform 1 from public.buildings b where b.id = p_building_id for update;

  if exists (
    select 1 from public.building_members m join auth.users u on u.id = m.user_id
    where m.building_id = p_building_id and lower(u.email) = clean
  ) then
    raise exception 'They''re already in this building.' using errcode = '23505', hint = 'already_member';
  end if;
  if exists (
    select 1 from public.building_invites i
    where i.building_id = p_building_id and i.email = clean and i.expires_at > now()
  ) then
    raise exception 'They already have an invite. Copy its link from the list.' using errcode = '23505', hint = 'already_invited';
  end if;

  -- An expired invite for the same email makes way for the new one.
  delete from public.building_invites i where i.building_id = p_building_id and i.email = clean;

  select count(*) into open_count from public.building_invites i
  where i.building_id = p_building_id and i.expires_at > now();
  if open_count >= private.max_open_invites() then
    raise exception 'This building has % open invites. Cancel some before inviting more.', private.max_open_invites()
      using errcode = '54000', hint = 'too_many_invites';
  end if;

  return query
  insert into public.building_invites as i (building_id, email, role, token, invited_by)
  values (p_building_id, clean, coalesce(p_role, 'member'), private.new_invite_token(), me)
  returning i.id, i.email, i.role, i.token, i.expires_at;
end;
$$;

-- 3. A new link for an invite: a new token and 7 more days. The old link stops working.
create function public.renew_invite(p_invite_id uuid)
returns table (id uuid, email text, role public.member_role, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  update public.building_invites as i
  set token = private.new_invite_token(), expires_at = now() + interval '7 days'
  where i.id = p_invite_id and private.is_building_owner(i.building_id)
  returning i.id, i.email, i.role, i.token, i.expires_at;
  -- Someone who isn't an owner gets the same answer as for an invite that doesn't exist.
  if not found then
    raise exception 'That invite wasn''t found. It may have been used or cancelled.' using errcode = 'P0002', hint = 'invite_not_found';
  end if;
end;
$$;

create function public.cancel_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.building_invites i where i.id = p_invite_id and private.is_building_owner(i.building_id);
  if not found then
    raise exception 'That invite wasn''t found. It may have been used or cancelled.' using errcode = 'P0002', hint = 'invite_not_found';
  end if;
end;
$$;

-- 4. What the join page shows, signed in or out. An unknown token returns no rows. Only what
-- the page needs: no address, no ids, nobody else's email. `joined_as` is the signed-in
-- caller's own role in the building, if they're already in it; null when signed out.
create function public.invite_details(p_token text)
returns table (building_name text, inviter_name text, email text, role public.member_role, expired boolean, joined_as public.member_role)
language sql
stable
security definer
set search_path = ''
as $$
  select b.name, nullif(btrim(p.full_name), ''), i.email, i.role, i.expires_at <= now(),
         (select m.role from public.building_members m where m.building_id = i.building_id and m.user_id = (select auth.uid()))
  from public.building_invites i
  join public.buildings b on b.id = i.building_id
  left join public.profiles p on p.id = i.invited_by
  where i.token = p_token;
$$;

-- 5. Joining. The account's email must be confirmed and match the invite, ignoring case. It's
-- read from auth.users, never taken from the caller. Adds them with the invite's role (an
-- owner is never lowered to member), removes the invite, and returns the building and role.
create function public.accept_invite(p_token text)
returns table (building_id uuid, role public.member_role)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  account auth.users;
  invite public.building_invites;
begin
  if me is null then
    raise exception 'Sign in to join.' using errcode = '42501', hint = 'not_signed_in';
  end if;

  -- Locks the invite, so a second accept at the same time waits, then finds it gone.
  select * into invite from public.building_invites i where i.token = p_token for update;
  if not found then
    raise exception 'That invite wasn''t found. It may have been used or cancelled.' using errcode = 'P0002', hint = 'invite_not_found';
  end if;
  if invite.expires_at <= now() then
    raise exception 'That invite has expired. Ask for a new link.' using errcode = '22023', hint = 'invite_expired';
  end if;

  select * into account from auth.users u where u.id = me;
  if account.email_confirmed_at is null then
    raise exception 'Confirm your email first.' using errcode = '42501', hint = 'email_unconfirmed';
  end if;
  if lower(account.email) is distinct from invite.email then
    raise exception 'This invite is for another email address.' using errcode = '42501', hint = 'wrong_email';
  end if;

  -- Someone already in the building only ever moves up: a member with an owner invite becomes
  -- an owner, and an owner stays an owner.
  insert into public.building_members as m (building_id, user_id, role)
  values (invite.building_id, me, invite.role)
  on conflict on constraint building_members_pkey do update set role = 'owner'
  where excluded.role = 'owner';

  delete from public.building_invites i where i.id = invite.id;

  return query
  select m.building_id, m.role from public.building_members m
  where m.building_id = invite.building_id and m.user_id = me;
end;
$$;

-- 6. The newest open invite for the signed-in person's confirmed email, or null. Used after
-- the confirmation email, so a new account lands on its invite, even on another device.
create function public.open_invite_for_me()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select i.token
  from auth.users u
  join public.building_invites i on i.email = lower(u.email)
  where u.id = (select auth.uid())
    and u.email_confirmed_at is not null
    and i.expires_at > now()
    and not exists (select 1 from public.building_members m where m.building_id = i.building_id and m.user_id = u.id)
  order by i.created_at desc, i.id
  limit 1;
$$;

-- 7. An owner who is removed or made a member loses the invites they made in that building.
-- Otherwise they could keep an owner link for another address of theirs and get back in.
create function private.drop_former_owner_invites()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    delete from public.building_invites i where i.building_id = old.building_id and i.invited_by = old.user_id;
  end if;
  return null;
end;
$$;

create trigger building_members_drop_former_owner_invites
  after update of role or delete on public.building_members
  for each row execute function private.drop_former_owner_invites();

revoke execute on function private.max_open_invites(), private.new_invite_token(), private.is_valid_email(text),
  private.drop_former_owner_invites() from public, anon, authenticated;

revoke execute on function public.create_invite(uuid, text, public.member_role), public.renew_invite(uuid),
  public.cancel_invite(uuid), public.accept_invite(text), public.open_invite_for_me(), public.invite_details(text)
  from public, anon;
grant execute on function public.create_invite(uuid, text, public.member_role), public.renew_invite(uuid),
  public.cancel_invite(uuid), public.accept_invite(text), public.open_invite_for_me() to authenticated;
grant execute on function public.invite_details(text) to anon, authenticated;
