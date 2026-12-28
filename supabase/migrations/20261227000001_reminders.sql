-- Task reminders: one email per task when it hits a milestone (due in a week, due today,
-- overdue). A background job per milestone calls the send-reminders edge function, which asks
-- reminders_due() what to send, sends it, and records each send in notification_log.
--
--   1. public.notification_settings: each person's choices. Off until they turn it on.
--   2. public.notification_log: one row per reminder sent. Its unique key stops double sends.
--   3. public.reminders_due(): who should hear about what, for one milestone. Server only.

-- A time zone name Postgres knows, like 'America/Los_Angeles'. A bad one would break the
-- reminders query for everyone, so it's checked on the way in.
create function private.is_time_zone(name text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from pg_catalog.pg_timezone_names t where t.name = is_time_zone.name);
$$;

-- The settings check runs as whoever saves them.
grant execute on function private.is_time_zone(text) to authenticated;

-- 1. Settings
create table public.notification_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  email_enabled boolean not null default false,
  -- Which reminders they want. All three unless they turn some off.
  milestones text[] not null default '{7_days,today,overdue}'
    check (milestones <@ array['7_days', 'today', 'overdue']),
  -- Their own "today", from the browser. Reminders follow it.
  time_zone text not null default 'UTC' check (private.is_time_zone(time_zone)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.notification_settings enable row level security;
revoke all on table public.notification_settings from anon, authenticated;
grant select, insert, delete on table public.notification_settings to authenticated;
grant update (email_enabled, milestones, time_zone, updated_at) on table public.notification_settings to authenticated;

create policy "People manage their own reminder settings"
  on public.notification_settings for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 2. What was sent
create table public.notification_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  schedule_id uuid not null references public.schedules (id) on delete cascade,
  milestone text not null check (milestone in ('7_days', 'today', 'overdue')),
  -- The due date it was about. Marking the task done moves its date, so the next cycle sends again.
  due_on date not null,
  channel text not null check (channel in ('email')),
  -- The email service's id for the message, to look it up there.
  provider_id text,
  sent_at timestamptz not null default now(),
  -- The edge function inserts this row before sending. A second run hits this and skips.
  unique (user_id, schedule_id, milestone, due_on, channel)
);

create index notification_log_schedule_id_idx on public.notification_log (schedule_id);

-- People can see what they were sent. Only the server (service role) writes here.
alter table public.notification_log enable row level security;
revoke all on table public.notification_log from anon, authenticated;
grant select on table public.notification_log to authenticated;

create policy "People see the reminders they were sent"
  on public.notification_log for select to authenticated
  using (user_id = (select auth.uid()));

-- 3. Who should hear about what. Windows instead of exact days, so a missed run catches up:
--   7_days:  due in 1 to 7 days (the email says the real count)
--   today:   due today
--   overdue: went overdue in the last 7 days
-- "Today" is each person's own, from their time zone. Paused schedules and anything already
-- sent for this milestone and due date are left out.
create function public.reminders_due(p_milestone text)
returns table (
  user_id uuid,
  email text,
  schedule_id uuid,
  task text,
  item text,
  room text,
  building text,
  due_on date,
  days_until integer,
  channels text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  with people as (
    select s.user_id, u.email::text as email, (now() at time zone s.time_zone)::date as today
    from public.notification_settings s
    join auth.users u on u.id = s.user_id
    where s.email_enabled
      and p_milestone = any (s.milestones)
      and u.email is not null
  )
  select
    p.user_id,
    p.email,
    sch.id,
    sch.title,
    i.name,
    sp.name,
    b.name,
    sch.next_due_on,
    sch.next_due_on - p.today,
    array['email']
  from people p
  join public.building_members m on m.user_id = p.user_id
  join public.buildings b on b.id = m.building_id
  join public.schedules sch on sch.building_id = b.id and sch.active
  join public.items i on i.id = sch.item_id
  join public.spaces sp on sp.id = i.space_id
  where case p_milestone
      when '7_days' then sch.next_due_on between p.today + 1 and p.today + 7
      when 'today' then sch.next_due_on = p.today
      when 'overdue' then sch.next_due_on between p.today - 7 and p.today - 1
      else false
    end
    and not exists (
      select 1 from public.notification_log l
      where l.user_id = p.user_id
        and l.schedule_id = sch.id
        and l.milestone = p_milestone
        and l.due_on = sch.next_due_on
    )
  order by p.user_id, sch.next_due_on, sch.title;
$$;

-- It reads every person's email, so only the server key may call it.
revoke execute on function public.reminders_due(text) from public, anon, authenticated;
grant execute on function public.reminders_due(text) to service_role;
