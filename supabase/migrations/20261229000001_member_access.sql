-- Owners and members. Owners run a building and can do everything. Members have a login but
-- will only ever see their own chores, so for now they see just the building, its rooms, and
-- who else is in it. Everything else becomes owner only.
--
-- private.is_building_member() (any role) and private.is_building_owner() stay as they are;
-- this changes which one each rule uses.

-- 1. Owner-only tables.
drop policy "Members manage their buildings' items" on public.items;
create policy "Owners manage their buildings' items"
  on public.items for all to authenticated
  using (private.is_building_owner(building_id))
  with check (private.is_building_owner(building_id));

drop policy "Members manage their buildings' schedules" on public.schedules;
create policy "Owners manage their buildings' schedules"
  on public.schedules for all to authenticated
  using (private.is_building_owner(building_id))
  with check (private.is_building_owner(building_id));

drop policy "Members manage their buildings' work" on public.work;
create policy "Owners manage their buildings' work"
  on public.work for all to authenticated
  using (private.is_building_owner(building_id))
  with check (private.is_building_owner(building_id));

drop policy "Members manage their buildings' history" on public.log_entries;
create policy "Owners manage their buildings' history"
  on public.log_entries for all to authenticated
  using (private.is_building_owner(building_id))
  with check (private.is_building_owner(building_id));

drop policy "Members manage their buildings' files" on public.attachments;
create policy "Owners manage their buildings' files"
  on public.attachments for all to authenticated
  using (private.is_building_owner(building_id))
  with check (private.is_building_owner(building_id));

-- "Helped by" tags.
drop policy "Members see work tags" on public.work_contacts;
drop policy "Members tag contacts on work" on public.work_contacts;
drop policy "Members remove work tags" on public.work_contacts;
create policy "Owners see work tags"
  on public.work_contacts for select to authenticated
  using (private.is_building_owner(private.work_building(work_id)));
create policy "Owners tag contacts on work"
  on public.work_contacts for insert to authenticated
  with check (private.is_building_owner(private.work_building(work_id)) and private.can_see_contact(contact_id));
create policy "Owners remove work tags"
  on public.work_contacts for delete to authenticated
  using (private.is_building_owner(private.work_building(work_id)));

drop policy "Members see history tags" on public.log_entry_contacts;
drop policy "Members tag contacts on history" on public.log_entry_contacts;
drop policy "Members remove history tags" on public.log_entry_contacts;
create policy "Owners see history tags"
  on public.log_entry_contacts for select to authenticated
  using (private.is_building_owner(private.log_entry_building(log_entry_id)));
create policy "Owners tag contacts on history"
  on public.log_entry_contacts for insert to authenticated
  with check (private.is_building_owner(private.log_entry_building(log_entry_id)) and private.can_see_contact(contact_id));
create policy "Owners remove history tags"
  on public.log_entry_contacts for delete to authenticated
  using (private.is_building_owner(private.log_entry_building(log_entry_id)));

-- Chats: still only your own, and only in buildings you own.
drop policy "People manage their own chats" on public.chats;
create policy "People manage their own chats"
  on public.chats for all to authenticated
  using (user_id = (select auth.uid()) and private.is_building_owner(building_id))
  with check (user_id = (select auth.uid()) and private.is_building_owner(building_id));

-- Attachment files in storage.
drop policy "Members manage their buildings' files" on storage.objects;
create policy "Owners manage their buildings' files"
  on storage.objects for all to authenticated
  using (bucket_id = 'attachments' and private.is_building_owner(private.try_uuid((storage.foldername(name))[1])))
  with check (bucket_id = 'attachments' and private.is_building_owner(private.try_uuid((storage.foldername(name))[1])));

-- 2. Buildings: any member still sees the building, but only owners edit it.
-- Insert, the creator's read exception, and delete (already owner only) are unchanged.
drop policy "Members edit their buildings" on public.buildings;
create policy "Owners edit their buildings"
  on public.buildings for update to authenticated
  using (private.is_building_owner(id))
  with check (private.is_building_owner(id));

-- 3. Rooms: any member sees them; only owners add, edit, or delete them.
drop policy "Members manage their buildings' spaces" on public.spaces;
create policy "Members see their buildings' spaces"
  on public.spaces for select to authenticated
  using (private.is_building_member(building_id));
create policy "Owners add spaces"
  on public.spaces for insert to authenticated
  with check (private.is_building_owner(building_id));
create policy "Owners edit spaces"
  on public.spaces for update to authenticated
  using (private.is_building_owner(building_id))
  with check (private.is_building_owner(building_id));
create policy "Owners delete spaces"
  on public.spaces for delete to authenticated
  using (private.is_building_owner(building_id));

-- 4. Contacts: yours, or tagged somewhere in a building you own. The contact photo rule in
-- storage uses this too, so members no longer see shared photos either.
create or replace function private.can_see_contact(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.contacts c where c.id = target and c.owner_id = (select auth.uid()))
    or exists (
      select 1 from public.work_contacts wc
      join public.work w on w.id = wc.work_id
      where wc.contact_id = target and private.is_building_owner(w.building_id)
    )
    or exists (
      select 1 from public.log_entry_contacts lc
      join public.log_entries l on l.id = lc.log_entry_id
      where lc.contact_id = target and private.is_building_owner(l.building_id)
    );
$$;

drop policy "Members see contacts tagged in their buildings" on public.contacts;
create policy "Owners see contacts tagged in their buildings"
  on public.contacts for select to authenticated
  using (private.can_see_contact(id));

-- 5. building_members and profiles reads stay: members may see who else is in the building.

-- 6. Reminders: only for buildings the person owns, for schedules and for work.
create or replace function public.reminders_due(p_milestone text)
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
  -- Everything with a date, in the buildings each person owns.
  dated as (
    select p.user_id, p.email, p.today, 'schedule' as kind, sch.id as schedule_id, null::uuid as work_id,
           sch.title as task, i.name as item, sp.name as room, b.name as building, sch.next_due_on as due_on
    from people p
    join public.building_members m on m.user_id = p.user_id and m.role = 'owner'
    join public.buildings b on b.id = m.building_id
    join public.schedules sch on sch.building_id = b.id and sch.active
    join public.items i on i.id = sch.item_id
    join public.spaces sp on sp.id = i.space_id
    union all
    select p.user_id, p.email, p.today, w.kind::text, null, w.id,
           w.title, i.name, coalesce(sp.name, item_space.name), b.name, w.planned_on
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

-- 7. A building always keeps at least one owner. Leaving, being removed, or being demoted is
-- refused when no other owner is left. Deleting the building, or the person's account, still
-- works: those rows are already gone when their cascades reach here.
create function private.keep_an_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  other_owners integer;
begin
  if old.role <> 'owner' then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and new.role = 'owner' and new.building_id = old.building_id then return new; end if;

  -- Deleting the building or the account cascades here; let those through.
  if not exists (select 1 from public.buildings where id = old.building_id) then return coalesce(new, old); end if;
  if not exists (select 1 from auth.users where id = old.user_id) then return coalesce(new, old); end if;

  -- Lock the building, so two owners leaving at once are checked one after the other.
  perform 1 from public.buildings where id = old.building_id for update;
  select count(*) into other_owners
  from public.building_members
  where building_id = old.building_id and role = 'owner' and user_id <> old.user_id;

  if other_owners = 0 then
    raise exception 'A building needs at least one owner. Make someone else an owner first, or delete the building.'
      using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger building_members_keep_an_owner
  before update or delete on public.building_members
  for each row execute function private.keep_an_owner();
