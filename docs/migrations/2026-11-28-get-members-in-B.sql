-- Phase 2 step B: run ONLY after the code that no longer reads members/map_pins with select('*') is live.

-- Link existing profiles / pins to a login email when the name matches exactly one person.
update public.members m set owner_email = a.email
  from public.authorized_emails a
 where m.owner_email is null and lower(trim(a.name)) = lower(trim(m.name))
   and (select count(*) from public.authorized_emails a2 where lower(trim(a2.name)) = lower(trim(m.name))) = 1;
update public.map_pins p set owner_email = a.email
  from public.authorized_emails a
 where p.owner_email is null and lower(trim(a.name)) = lower(trim(p.name))
   and (select count(*) from public.authorized_emails a2 where lower(trim(a2.name)) = lower(trim(p.name))) = 1;

-- Members read every column except owner_email.
revoke select on public.members from authenticated, anon;
revoke select on public.map_pins from authenticated, anon;
grant select (id, name, location, specialty, bio, website, linkedin, photo_url, approved, created_at, instagram) on public.members to authenticated;
grant select (id, name, location, approved, created_at, map_area) on public.map_pins to authenticated;

-- A member may only attach their own email when they submit.
drop policy if exists "members suggest" on public.members;
drop policy if exists "members suggest" on public.map_pins;
create policy "members suggest" on public.members for insert to authenticated
  with check (approved = false and (select public.is_member())
              and (owner_email is null or lower(owner_email) = lower(auth.jwt() ->> 'email')));
create policy "members suggest" on public.map_pins for insert to authenticated
  with check (approved = false and (select public.is_member())
              and (owner_email is null or lower(owner_email) = lower(auth.jwt() ->> 'email')));

