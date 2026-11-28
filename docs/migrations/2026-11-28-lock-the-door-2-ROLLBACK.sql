-- Emergency undo for step 2: puts back the old open policies (public read/write).
do $$
declare r record; t text;
begin
  for r in select tablename, policyname from pg_policies where schemaname = 'public'
            and tablename in ('recordings','resources','events','links','members','map_pins','announcements','authorized_emails','site_settings')
  loop execute format('drop policy %I on public.%I', r.policyname, r.tablename); end loop;
  foreach t in array array['recordings','resources','events','links','members','map_pins','announcements','authorized_emails'] loop
    execute format('create policy "public read" on public.%I for select using (true)', t);
    execute format('create policy "public insert" on public.%I for insert with check (true)', t);
    execute format('create policy "public update" on public.%I for update using (true)', t);
    execute format('create policy "public delete" on public.%I for delete using (true)', t);
  end loop;
  create policy "public read settings" on public.site_settings for select to anon, authenticated using (true);
  create policy "public write settings" on public.site_settings for all to anon, authenticated using (true) with check (true);
end $$;
