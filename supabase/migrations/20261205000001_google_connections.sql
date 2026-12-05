-- A person's connected Google account (Calendar and/or Gmail), so the agent can act for them later.
--
-- This is our own OAuth flow (app/api/google), not Supabase's Google sign-in: Supabase doesn't keep
-- or refresh Google's tokens, and people who signed up with email have none.
--
-- The refresh token is encrypted by the server (lib/google/crypto.ts) before it's saved, so the row
-- is useless to anyone who reads it from the browser.

create table public.google_connections (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- The Google account that was connected (it can differ from the Rookpilot log-in).
  google_email text,
  -- Every scope Google has granted so far. Connecting another service adds to this list.
  scopes text[] not null default '{}',
  refresh_token_enc text not null,
  -- 'expired' once Google refuses the refresh token (revoked, or too old): reconnect to fix.
  status text not null default 'connected' check (status in ('connected', 'expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.google_connections enable row level security;
revoke all on table public.google_connections from anon, authenticated;
grant select, insert, update, delete on table public.google_connections to authenticated;

-- Each person sees and changes only their own connection.
create policy "People manage their own Google connection"
  on public.google_connections for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
