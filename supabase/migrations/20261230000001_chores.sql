-- Chores: owners set them, one time or repeating, and assign them to people in the building.
-- Each date a chore falls on is a turn. Members see only their own turns, mark them done, and
-- can hand one date to someone else. All writes go through the functions below.

-- 1. How a chore repeats. Weeks start on Sunday (0), like the app's calendar.
--   {"kind": "once"}
--   {"kind": "days", "count": 3}
--   {"kind": "weekly", "count": 1, "weekdays": [0, 2]}
--   {"kind": "monthly", "day": 31}        short months use their last day
-- Always true or false, never null, so a bad value can't slip past the check.
create function private.is_whole_number(value jsonb, low integer, high integer)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if value is null or jsonb_typeof(value) <> 'number' or value::text !~ '^[0-9]{1,4}$' then return false; end if;
  return value::text::integer between low and high;
end;
$$;

create function private.is_chore_repeat(r jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  keys text[];
  weekdays jsonb;
begin
  if r is null or jsonb_typeof(r) <> 'object' then return false; end if;
  keys := array(select jsonb_object_keys(r) order by 1);
  case r ->> 'kind'
    when 'once' then
      return keys = array['kind'];
    when 'days' then
      return keys = array['count', 'kind'] and private.is_whole_number(r -> 'count', 1, 365);
    when 'weekly' then
      if keys <> array['count', 'kind', 'weekdays'] or not private.is_whole_number(r -> 'count', 1, 52) then return false; end if;
      weekdays := r -> 'weekdays';
      if jsonb_typeof(weekdays) <> 'array' or jsonb_array_length(weekdays) = 0 then return false; end if;
      if exists (select 1 from jsonb_array_elements(weekdays) d where not private.is_whole_number(d, 0, 6)) then return false; end if;
      return (select count(distinct d::text) from jsonb_array_elements(weekdays) d) = jsonb_array_length(weekdays);
    when 'monthly' then
      return keys = array['day', 'kind'] and private.is_whole_number(r -> 'day', 1, 31);
    else
      return false;
  end case;
end;
$$;

-- 2. The chore itself.
create table public.chores (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  notes text not null default '',
  space_id uuid,
  -- Who does it by default. Only people in the building; removing them unassigns it.
  assignee_id uuid,
  repeat jsonb not null check (private.is_chore_repeat(repeat)),
  starts_on date not null,
  -- Paused chores keep their history but get no new turns.
  active boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (space_id, building_id) references public.spaces (id, building_id) on delete set null (space_id),
  foreign key (building_id, assignee_id) references public.building_members (building_id, user_id) on delete set null (assignee_id),
  unique (id, building_id)
);

create index chores_building_assignee_idx on public.chores (building_id, assignee_id);

-- 3. One row per date. A turn can be handed to someone else without changing the chore.
create table public.chore_turns (
  id uuid primary key default gen_random_uuid(),
  chore_id uuid not null,
  building_id uuid not null,
  due_on date not null,
  assignee_id uuid,
  -- The first person who handed this date away. Cleared when it comes back to them.
  handed_from uuid,
  -- True when this date's assignee differs from the chore's.
  reassigned boolean not null default false,
  done_at timestamptz,
  -- Who marked it done. Points at the account, so it survives them leaving the building.
  done_by uuid references auth.users (id) on delete set null,
  foreign key (chore_id, building_id) references public.chores (id, building_id) on delete cascade,
  foreign key (building_id, assignee_id) references public.building_members (building_id, user_id) on delete set null (assignee_id),
  foreign key (building_id, handed_from) references public.building_members (building_id, user_id) on delete set null (handed_from),
  check (done_by is null or done_at is not null),
  unique (chore_id, due_on)
);

create index chore_turns_building_due_idx on public.chore_turns (building_id, due_on);
create index chore_turns_assignee_due_idx on public.chore_turns (assignee_id, due_on);
create index chore_turns_handed_from_idx on public.chore_turns (building_id, handed_from) where handed_from is not null;
create index chore_turns_done_by_idx on public.chore_turns (done_by) where done_by is not null;

-- 4. Access. Nobody writes directly: the functions below do it.
alter table public.chores enable row level security;
revoke all on table public.chores from anon, authenticated;
grant select, delete on table public.chores to authenticated;

alter table public.chore_turns enable row level security;
revoke all on table public.chore_turns from anon, authenticated;
grant select on table public.chore_turns to authenticated;

-- Whether the signed-in person has a turn of this chore. Runs as the table owner so the
-- chores rule can ask without the turns rule getting in the way.
create function private.has_chore_turn(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.chore_turns t
    where t.chore_id = target and t.assignee_id = (select auth.uid())
  );
$$;

revoke execute on function private.has_chore_turn(uuid) from public, anon;
grant execute on function private.has_chore_turn(uuid) to authenticated;

create policy "Owners see their buildings' chores, and people see chores they have a turn of"
  on public.chores for select to authenticated
  using (private.is_building_owner(building_id) or private.has_chore_turn(id));

create policy "Owners delete chores"
  on public.chores for delete to authenticated
  using (private.is_building_owner(building_id));

create policy "Owners see their buildings' turns, and people see their own"
  on public.chore_turns for select to authenticated
  using (private.is_building_owner(building_id) or assignee_id = (select auth.uid()));

-- 5. The dates a chore falls on between two days, never before it starts.
create function private.chore_dates(repeat jsonb, starts_on date, from_date date, to_date date)
returns setof date
language sql
immutable
set search_path = ''
as $$
  select d::date
  from generate_series(greatest(starts_on, from_date)::timestamp, to_date::timestamp, interval '1 day') as d
  where case repeat ->> 'kind'
    when 'once' then d::date = starts_on
    when 'days' then (d::date - starts_on) % (repeat ->> 'count')::integer = 0
    -- Every N weeks, counted from the Sunday of the week it starts in.
    when 'weekly' then
      extract(dow from d)::integer in (select jsonb_array_elements_text(repeat -> 'weekdays')::integer)
      and ((d::date - extract(dow from d)::integer) - (starts_on - extract(dow from starts_on)::integer)) / 7
          % (repeat ->> 'count')::integer = 0
    when 'monthly' then
      extract(day from d)::integer = least(
        (repeat ->> 'day')::integer,
        extract(day from date_trunc('month', d) + interval '1 month - 1 day')::integer
      )
    else false
  end
  order by 1;
$$;

-- Adds the chore's missing turns between two days, for its assignee. Never changes a turn.
-- Shared by save_chore and fill_chore_turns.
create function private.add_chore_turns(target uuid, from_date date, to_date date)
returns integer
language sql
set search_path = ''
as $$
  with added as (
    insert into public.chore_turns (chore_id, building_id, due_on, assignee_id)
    select c.id, c.building_id, d, c.assignee_id
    from public.chores c, private.chore_dates(c.repeat, c.starts_on, from_date, to_date) as d
    where c.id = target
    on conflict (chore_id, due_on) do nothing
    returning 1
  )
  select count(*)::integer from added;
$$;

revoke execute on function private.add_chore_turns(uuid, date, date) from public, anon, authenticated;

-- How far ahead turns are made.
create function private.chore_days_ahead()
returns integer
language sql
immutable
set search_path = ''
as $$ select 56 $$;

-- 6. Creating or changing a chore, with its turns. Owners only.
-- `chore` is the whole chore as a chores row; `p_today` is the person's own date.
create function public.save_chore(chore jsonb, p_today date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  utc_today date := (now() at time zone 'utc')::date;
  saved public.chores;
  existing public.chores;
begin
  if me is null then raise exception 'Sign in to save chores.' using errcode = '42501'; end if;
  if p_today is null or p_today not between utc_today - 1 and utc_today + 1 then
    raise exception 'Today''s date looks wrong. Check your device''s clock and try again.' using errcode = '22023';
  end if;

  saved := jsonb_populate_record(null::public.chores, chore);
  saved.id := coalesce(saved.id, gen_random_uuid());
  saved.notes := coalesce(saved.notes, '');
  saved.active := coalesce(saved.active, true);

  select * into existing from public.chores where id = saved.id for update;
  if found then
    if not private.is_building_owner(existing.building_id) then
      raise exception 'That chore wasn''t found.' using errcode = 'P0002';
    end if;
    if saved.building_id is distinct from existing.building_id then
      raise exception 'A chore can''t move to another building.' using errcode = '22023';
    end if;
    update public.chores
    set title = saved.title, notes = saved.notes, space_id = saved.space_id, assignee_id = saved.assignee_id,
        repeat = saved.repeat, starts_on = saved.starts_on, active = saved.active
    where id = saved.id;
  else
    if saved.building_id is null or not private.is_building_owner(saved.building_id) then
      raise exception 'Only owners of the building can add chores.' using errcode = '42501';
    end if;
    insert into public.chores (id, building_id, title, notes, space_id, assignee_id, repeat, starts_on, active)
    values (saved.id, saved.building_id, saved.title, saved.notes, saved.space_id, saved.assignee_id,
            saved.repeat, saved.starts_on, saved.active);
  end if;

  if not saved.active then
    -- Paused: no open turns from today on, handed-off ones included.
    delete from public.chore_turns
    where chore_id = saved.id and done_at is null and due_on >= p_today;
  elsif saved.repeat ->> 'kind' = 'once' then
    -- One open turn only, on its date, even if that date has passed. Handed-off ones elsewhere go too.
    delete from public.chore_turns
    where chore_id = saved.id and done_at is null and due_on <> saved.starts_on;
    -- A new assignee takes the date over; otherwise the turn, and any hand-off, stays as it is.
    if existing.id is null or existing.assignee_id is distinct from saved.assignee_id then
      update public.chore_turns
      set assignee_id = saved.assignee_id, handed_from = null, reassigned = false
      where chore_id = saved.id and done_at is null;
    end if;
    perform private.add_chore_turns(saved.id, saved.starts_on, saved.starts_on);
  else
    -- Coming dates that no longer fit go. Finished, handed-off, and past turns stay, and so do the
    -- ids of the dates that still fit, so a screen or a sent reminder keeps pointing at the same turn.
    delete from public.chore_turns t
    where t.chore_id = saved.id and t.done_at is null and not t.reassigned and t.due_on >= p_today
      and t.due_on not in (
        select d from private.chore_dates(saved.repeat, saved.starts_on, p_today, p_today + private.chore_days_ahead()) as d
      );
    update public.chore_turns
    set assignee_id = saved.assignee_id, handed_from = null
    where chore_id = saved.id and done_at is null and not reassigned and due_on >= p_today
      and (assignee_id is distinct from saved.assignee_id or handed_from is not null);
    perform private.add_chore_turns(saved.id, greatest(saved.starts_on, p_today), p_today + private.chore_days_ahead());
  end if;

  -- Open turns are handed off exactly when their assignee differs from the chore's. One that now
  -- matches it is no longer handed off, so it has no giver either.
  update public.chore_turns
  set reassigned = assignee_id is distinct from saved.assignee_id,
      handed_from = case when assignee_id is distinct from saved.assignee_id then handed_from end
  where chore_id = saved.id and done_at is null
    and (reassigned is distinct from (assignee_id is distinct from saved.assignee_id)
         or (handed_from is not null and assignee_id is not distinct from saved.assignee_id));

  return saved.id;
end;
$$;

revoke execute on function public.save_chore(jsonb, date) from public, anon;
grant execute on function public.save_chore(jsonb, date) to authenticated;

-- 7. Keeps every active chore's turns 8 weeks ahead. Adds only. For the server's daily run.
-- Starts the day after the UTC date: ahead of UTC that date can be someone's yesterday, and
-- save_chore already made everything up to 56 days out.
create function public.fill_chore_turns()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  utc_today date := (now() at time zone 'utc')::date;
  added integer := 0;
  target uuid;
begin
  for target in select id from public.chores where active order by id loop
    added := added + private.add_chore_turns(target, utc_today + 1, utc_today + private.chore_days_ahead());
  end loop;
  return added;
end;
$$;

revoke execute on function public.fill_chore_turns() from public, anon, authenticated;
grant execute on function public.fill_chore_turns() to service_role;

-- 8. One date at a time: done, not done, or handed to someone else.
-- The turn, locked, if the signed-in person may change it: its assignee or an owner.
-- Someone else's turn gets the same error as a missing one.
create function private.lock_chore_turn(target uuid)
returns public.chore_turns
language plpgsql
security definer
set search_path = ''
as $$
declare
  turn public.chore_turns;
begin
  select * into turn from public.chore_turns where id = target for update;
  if not found
    or (select auth.uid()) is null
    or not (turn.assignee_id = (select auth.uid()) or private.is_building_owner(turn.building_id)) then
    raise exception 'That chore wasn''t found.' using errcode = 'P0002';
  end if;
  return turn;
end;
$$;

revoke execute on function private.lock_chore_turn(uuid) from public, anon, authenticated;

create function public.complete_chore(turn_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  turn public.chore_turns := private.lock_chore_turn(turn_id);
begin
  if turn.done_at is not null then return; end if;
  update public.chore_turns set done_at = now(), done_by = (select auth.uid()) where id = turn.id;
end;
$$;

create function public.reopen_chore(turn_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  turn public.chore_turns := private.lock_chore_turn(turn_id);
begin
  update public.chore_turns set done_at = null, done_by = null where id = turn.id;
end;
$$;

-- Owners can pass null to unassign the date.
create function public.hand_off_chore(turn_id uuid, to_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  turn public.chore_turns := private.lock_chore_turn(turn_id);
  chore_assignee uuid;
begin
  if turn.done_at is not null then
    raise exception 'That chore is already done, so it can''t be handed off.' using errcode = '22023';
  end if;
  if to_user is null and not private.is_building_owner(turn.building_id) then
    raise exception 'Only an owner can unassign a chore.' using errcode = '42501';
  end if;
  if to_user is not distinct from turn.assignee_id then return; end if;
  if to_user is not null and not exists (
    select 1 from public.building_members m where m.building_id = turn.building_id and m.user_id = to_user
  ) then
    raise exception 'They aren''t in this building.' using errcode = '22023';
  end if;

  select assignee_id into chore_assignee from public.chores where id = turn.chore_id;
  update public.chore_turns
  set assignee_id = to_user,
      -- The first giver stays through later hand-offs, and clears when it comes back or is unassigned.
      handed_from = case
        when to_user is null or to_user = turn.handed_from then null
        else coalesce(turn.handed_from, turn.assignee_id)
      end,
      reassigned = to_user is distinct from chore_assignee
  where id = turn.id;
end;
$$;

revoke execute on function public.complete_chore(uuid), public.reopen_chore(uuid), public.hand_off_chore(uuid, uuid) from public, anon;
grant execute on function public.complete_chore(uuid), public.reopen_chore(uuid), public.hand_off_chore(uuid, uuid) to authenticated;

-- 9. When someone leaves, the database unassigns their chores and turns. This runs after that
-- (triggers run in name order, after the built-in ones), so open turns still follow the rules
-- above: handed_from clears when a date is unassigned, and reassigned matches the chore again.
create function private.tidy_chore_turns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The building itself is being deleted, and its chores with it.
  if not exists (select 1 from public.buildings where id = old.building_id) then return null; end if;
  update public.chore_turns t
  set handed_from = case when t.assignee_id is null then null else t.handed_from end,
      reassigned = t.assignee_id is distinct from c.assignee_id
  from public.chores c
  where c.id = t.chore_id and t.building_id = old.building_id and t.done_at is null
    and (t.reassigned is distinct from (t.assignee_id is distinct from c.assignee_id)
         or (t.assignee_id is null and t.handed_from is not null));
  return null;
end;
$$;

create trigger building_members_tidy_chore_turns
  after delete on public.building_members
  for each row execute function private.tidy_chore_turns();
