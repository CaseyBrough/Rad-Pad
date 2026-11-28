-- Lock the door, step 2 of 2. Run ONLY after the code that uses admin_rows /
-- admin_write / email_is_authorized / events_feed is live (step 1 + deploy).
-- Replaces the open "anyone with the public key can do anything" policies.

do $$
declare r record;
begin
  for r in select tablename, policyname from pg_policies
            where schemaname = 'public'
              and tablename in ('recordings','resources','events','links','members','map_pins',
                                'announcements','authorized_emails','site_settings')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- Signed-in members (email on the login list) can read the hub.
create policy "members read" on public.recordings    for select to authenticated using ((select public.is_member()));
create policy "members read" on public.resources     for select to authenticated using ((select public.is_member()));
create policy "members read" on public.events        for select to authenticated using ((select public.is_member()));
create policy "members read" on public.announcements for select to authenticated using ((select public.is_member()));
create policy "members read" on public.links         for select to authenticated using ((select public.is_member()));
create policy "members read" on public.members       for select to authenticated using ((select public.is_member()));
create policy "members read" on public.map_pins      for select to authenticated using ((select public.is_member()));

-- Members can suggest a link, a Directory profile or a map pin; it waits for approval.
create policy "members suggest" on public.links    for insert to authenticated with check (approved = false and (select public.is_member()));
create policy "members suggest" on public.members  for insert to authenticated with check (approved = false and (select public.is_member()));
create policy "members suggest" on public.map_pins for insert to authenticated with check (approved = false and (select public.is_member()));

-- Login list: a signed-in person sees only their own row (the sign-in check in _app.js).
create policy "own row" on public.authorized_emails for select to authenticated
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

-- Settings: the call defaults are public (the booking API reads them); the rest is members only.
create policy "public call defaults" on public.site_settings for select to anon, authenticated
  using (key in ('default_call_time', 'default_call_duration'));
create policy "members read" on public.site_settings for select to authenticated using ((select public.is_member()));

-- No insert/update/delete policies otherwise: the admin writes through admin_write().
