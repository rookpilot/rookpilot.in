-- Chore emails: the person a chore date is assigned to hears about it once on the day it's due,
-- and once if it goes overdue. On by default, with an off switch, and separate from building
-- reminders: neither switch changes the other.
--
--   1. notification_settings.chore_emails: the off switch. No row counts as on.
--   2. notification_log: a row can be about a chore date too (still exactly one subject).
--   3. reminders_due(): returns chore dates as kind 'chore'. Schedules, projects and repairs
--      are returned exactly as before.

-- 1. The switch
alter table public.notification_settings add column chore_emails boolean not null default true;
grant update (chore_emails) on table public.notification_settings to authenticated;

-- 2. The log
alter table public.notification_log
  add column chore_turn_id uuid references public.chore_turns (id) on delete cascade,
  drop constraint notification_log_one_subject,
  add constraint notification_log_one_subject check (num_nonnulls(schedule_id, work_id, chore_turn_id) = 1),
  drop constraint notification_log_once,
  -- One send per person, subject, milestone, date and channel. Empty columns count as equal.
  add constraint notification_log_once
    unique nulls not distinct (user_id, schedule_id, work_id, chore_turn_id, milestone, due_on, channel);

create index notification_log_chore_turn_id_idx on public.notification_log (chore_turn_id);

-- 3. Who should hear about what. Same windows as before:
--   7_days:  due in 1 to 7 days (never for chores)
--   today:   due today
--   overdue: went overdue in the last 7 days
--
-- Chore dates go only to whoever has the date now, member or owner, while they're in the
-- building, have a confirmed email and haven't turned chore emails off. Done dates, unassigned
-- dates and paused chores send nothing. Unlike the other kinds, someone with no settings row
-- gets them. "Today" is their own: their saved time zone, or else that of the building's
-- earliest owner who has saved one, or else UTC.
--
-- The return columns change, so the function is replaced.
drop function public.reminders_due(text);

create function public.reminders_due(p_milestone text)
returns table (
  user_id uuid,
  email text,
  kind text,          -- 'schedule', 'project', 'repair' or 'chore'
  schedule_id uuid,   -- set for schedules
  work_id uuid,       -- set for projects and repairs
  chore_turn_id uuid, -- set for chores: the one date
  task text,
  item text,          -- may be empty for projects and repairs; empty for chores
  room text,          -- may be empty for projects, repairs and chores
  building text,
  due_on date,
  days_until integer,
  channels text[],
  notes text,         -- chores only: the chore's notes, maybe ''
  role text           -- chores only: the person's role in the building, for the email's link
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
  ),
  -- Everything with a date, in the buildings each person owns.
  dated as (
    select p.user_id, p.email, p.today, 'schedule' as kind, sch.id as schedule_id, null::uuid as work_id,
           null::uuid as chore_turn_id, sch.title as task, i.name as item, sp.name as room, b.name as building,
           sch.next_due_on as due_on, null::text as notes, null::text as role
    from people p
    join public.building_members m on m.user_id = p.user_id and m.role = 'owner'
    join public.buildings b on b.id = m.building_id
    join public.schedules sch on sch.building_id = b.id and sch.active
    join public.items i on i.id = sch.item_id
    join public.spaces sp on sp.id = i.space_id
    union all
    select p.user_id, p.email, p.today, w.kind::text, null, w.id, null,
           w.title, i.name, coalesce(sp.name, item_space.name), b.name, w.planned_on, null, null
    from people p
    join public.building_members m on m.user_id = p.user_id and m.role = 'owner'
    join public.buildings b on b.id = m.building_id
    join public.work w on w.building_id = b.id
    left join public.items i on i.id = w.item_id
    left join public.spaces sp on sp.id = w.space_id
    left join public.spaces item_space on item_space.id = i.space_id
    where w.planned_on is not null
      and (
        (w.kind = 'project' and w.status = 'in_progress')
        or (w.kind = 'repair' and w.status in ('open', 'in_progress'))
      )
    union all
    -- Open chore dates near today, for whoever has them. The date range is wide enough for any
    -- time zone; the windows below use the person's own today.
    select t.assignee_id, u.email::text,
           (now() at time zone coalesce(s.time_zone, owner_zone.time_zone, 'UTC'))::date,
           'chore', null, null, t.id, c.title, null, sp.name, b.name, t.due_on, c.notes, m.role::text
    from public.chore_turns t
    join public.chores c on c.id = t.chore_id and c.active
    join public.building_members m on m.building_id = t.building_id and m.user_id = t.assignee_id
    join public.buildings b on b.id = t.building_id
    join auth.users u on u.id = t.assignee_id
    left join public.spaces sp on sp.id = c.space_id
    left join public.notification_settings s on s.user_id = t.assignee_id
    -- No time zone of their own: the building's earliest owner who has saved one.
    left join lateral (
      select os.time_zone
      from public.building_members om
      join public.notification_settings os on os.user_id = om.user_id
      where om.building_id = t.building_id and om.role = 'owner'
      order by om.created_at, om.user_id
      limit 1
    ) owner_zone on s.user_id is null
    where p_milestone in ('today', 'overdue')
      and t.done_at is null
      and t.due_on between (now() at time zone 'utc')::date - 9 and (now() at time zone 'utc')::date + 2
      and coalesce(s.chore_emails, true)
      and u.email is not null
      and u.email_confirmed_at is not null
  )
  select d.user_id, d.email, d.kind, d.schedule_id, d.work_id, d.chore_turn_id, d.task, d.item, d.room, d.building,
         d.due_on, d.due_on - d.today, array['email'], d.notes, d.role
  from dated d
  where case p_milestone
      when '7_days' then d.due_on between d.today + 1 and d.today + 7
      when 'today' then d.due_on = d.today
      when 'overdue' then d.due_on between d.today - 7 and d.today - 1
      else false
    end
    and not exists (
      select 1 from public.notification_log l
      where l.user_id = d.user_id
        and l.schedule_id is not distinct from d.schedule_id
        and l.work_id is not distinct from d.work_id
        and l.chore_turn_id is not distinct from d.chore_turn_id
        and l.milestone = p_milestone
        and l.due_on = d.due_on
    )
  order by d.user_id, d.due_on, d.task;
$$;

-- It reads every person's email, so only the server key may call it.
revoke execute on function public.reminders_due(text) from public, anon, authenticated;
grant execute on function public.reminders_due(text) to service_role;
