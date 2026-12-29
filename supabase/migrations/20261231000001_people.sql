-- The People tab: owners see who is in the building, with their emails, and can change roles
-- or remove people. Removing someone reuses what's already here: keep_an_owner protects the
-- last owner, the foreign keys unassign their chores and dates, and tidy_chore_turns fixes up
-- the hand-offs.

-- 1. Nobody adds people directly any more. Creating a building still makes its creator the
-- owner (add_building_owner runs as the table owner), and invites will add people through their
-- own function. Without this, an owner could add any account and then read its email below.
drop policy "Owners add people" on public.building_members;
revoke insert, update on table public.building_members from authenticated;

-- Owners may change a role, and nothing else: a row can't be moved to another person or building.
grant update (role) on table public.building_members to authenticated;

-- 2. The emails of the people in one building, for its owners only. Anyone else gets no rows.
-- profiles has no email and auth.users isn't readable, so this reads it as the table owner.
create function public.building_people_emails(p_building_id uuid)
returns table (user_id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, u.email::text
  from public.building_members m
  join auth.users u on u.id = m.user_id
  where m.building_id = p_building_id
    and private.is_building_owner(p_building_id)
  order by m.user_id;
$$;

revoke execute on function public.building_people_emails(uuid) from public, anon;
grant execute on function public.building_people_emails(uuid) to authenticated;
