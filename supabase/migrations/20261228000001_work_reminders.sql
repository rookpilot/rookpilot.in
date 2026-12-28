-- Reminders for projects and repairs, not just repeating tasks. A project in progress, or an
-- open or in-progress repair, with a planned date gets the same three reminders as a schedule:
-- a week before, on the day, and once it's overdue. Ideas, plans, done projects and fixed
-- repairs never get one.
--
--   1. notification_log: a row is about a schedule or a piece of work (exactly one).
--   2. reminders_due(): returns both, with a kind saying which.

-- 1. The log
alter table public.notification_log
  alter column schedule_id drop not null,
  add column work_id uuid references public.work (id) on delete cascade,
  add constraint notification_log_one_subject check (num_nonnulls(schedule_id, work_id) = 1),
  drop constraint notification_log_user_id_schedule_id_milestone_due_on_chann_key,
  -- One send per person, task, milestone, date and channel. The empty column is treated as
  -- equal, so a second send for the same project is still refused.
  add constraint notification_log_once unique nulls not distinct (user_id, schedule_id, work_id, milestone, due_on, channel);

create index notification_log_work_id_idx on public.notification_log (work_id);

-- 2. Who should hear about what. Same windows as before:
--   7_days:  due in 1 to 7 days
--   today:   due today
--   overdue: went overdue in the last 7 days
-- The return columns change, so the function is replaced.
drop function public.reminders_due(text);

create function public.reminders_due(p_milestone text)
returns table (
  user_id uuid,
  email text,
  kind text,          -- 'schedule', 'project' or 'repair'
  schedule_id uuid,   -- set for schedules
  work_id uuid,       -- set for projects and repairs
  task text,
  item text,          -- may be empty for projects and repairs
  room text,          -- may be empty for projects and repairs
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
  ),
  -- Everything with a date, in the buildings each person belongs to.
  dated as (
    select p.user_id, p.email, p.today, 'schedule' as kind, sch.id as schedule_id, null::uuid as work_id,
           sch.title as task, i.name as item, sp.name as room, b.name as building, sch.next_due_on as due_on
    from people p
    join public.building_members m on m.user_id = p.user_id
    join public.buildings b on b.id = m.building_id
    join public.schedules sch on sch.building_id = b.id and sch.active
    join public.items i on i.id = sch.item_id
    join public.spaces sp on sp.id = i.space_id
    union all
    select p.user_id, p.email, p.today, w.kind::text, null, w.id,
           w.title, i.name, coalesce(sp.name, item_space.name), b.name, w.planned_on
    from people p
    join public.building_members m on m.user_id = p.user_id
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
  )
  select d.user_id, d.email, d.kind, d.schedule_id, d.work_id, d.task, d.item, d.room, d.building,
         d.due_on, d.due_on - d.today, array['email']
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
        and l.milestone = p_milestone
        and l.due_on = d.due_on
    )
  order by d.user_id, d.due_on, d.task;
$$;

-- It reads every person's email, so only the server key may call it.
revoke execute on function public.reminders_due(text) from public, anon, authenticated;
grant execute on function public.reminders_due(text) to service_role;
