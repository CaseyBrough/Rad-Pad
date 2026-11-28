-- Phase 5 (2026-11-28): admin time-savers + loose ends.
-- Applied as migration "phase_5". New tables: RLS on, no policies, grants revoked
-- (reached only through the definer functions below).

-- 1. Member notes: who referred them + private admin notes on the login list.
alter table public.authorized_emails add column if not exists referred_by text check (referred_by is null or char_length(referred_by) <= 200);
alter table public.authorized_emails add column if not exists admin_notes text check (admin_notes is null or char_length(admin_notes) <= 5000);

create or replace function public.admin_member_activity(k text) returns jsonb
language plpgsql security definer set search_path to 'public', 'auth' as $function$
declare out jsonb;
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'email', a.email, 'name', a.name, 'added', a.created_at,
      'referred_by', a.referred_by, 'admin_notes', a.admin_notes,
      'last_sign_in', u.last_sign_in_at,
      'last_seen', (select max(coalesce(s.refreshed_at, s.updated_at, s.created_at)) from auth.sessions s where s.user_id = u.id),
      'invite_count', a.invite_count, 'last_invited', a.last_invited_at,
      'specialty', (select m.specialty from public.members m where lower(m.owner_email) = lower(a.email)
                       or (m.owner_email is null and lower(trim(m.name)) = lower(trim(a.name))) order by m.approved desc limit 1),
      'profile', (select case when bool_or(m.approved) then 'live' when count(*) > 0 then 'pending' else null end
                    from public.members m where lower(m.owner_email) = lower(a.email)
                       or (m.owner_email is null and lower(trim(m.name)) = lower(trim(a.name)))),
      'pin', (select case when bool_or(p.approved) then 'live' when count(*) > 0 then 'pending' else null end
                from public.map_pins p where lower(p.owner_email) = lower(a.email)
                   or (p.owner_email is null and lower(trim(p.name)) = lower(trim(a.name)))),
      'views_30d', (select count(*) from public.page_views v where v.email = lower(a.email) and v.at > now() - interval '30 days'),
      'calls_watched', (select count(distinct v.recording_id) from public.page_views v where v.email = lower(a.email) and v.recording_id is not null)
    ) order by a.created_at desc), '[]'::jsonb) into out
  from public.authorized_emails a
  left join auth.users u on lower(u.email) = lower(a.email);
  return out;
end $function$;

-- 2. Weekly call template. Settings live in site_settings 'call_template' (JSON text).
--    A date is generated once; if Casey deletes that call it is not made again.
create table if not exists public.call_template_log (
  event_date text primary key,
  made_at timestamptz not null default now()
);
alter table public.call_template_log enable row level security;
revoke all on public.call_template_log from anon, authenticated;

create or replace function public.weekly_calls_make() returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare
  t jsonb; d date; today date := (now() at time zone 'America/New_York')::date;
  made text[] := '{}'; skipped text[] := '{}'; ds text; wd int; weeks int;
begin
  select value::jsonb into t from public.site_settings where key = 'call_template';
  if t is null or coalesce((t ->> 'on')::boolean, false) = false then return jsonb_build_object('on', false, 'made', made); end if;
  wd := coalesce((t ->> 'weekday')::int, 2);               -- 0 = Sunday … 2 = Tuesday
  weeks := least(greatest(coalesce((t ->> 'weeks')::int, 4), 1), 8);
  d := today + ((wd - extract(dow from today)::int + 7) % 7);
  while d <= today + weeks * 7 loop
    ds := to_char(d, 'YYYY-MM-DD');
    if exists (select 1 from public.call_template_log where event_date = ds) then
      null;
    elsif exists (select 1 from public.events where event_date = ds) then
      insert into public.call_template_log (event_date) values (ds);
      skipped := skipped || ds;
    else
      insert into public.events (title, type, platform, event_date, time, duration, zoom_url, description)
      values (coalesce(nullif(t ->> 'title', ''), 'Weekly group call'), coalesce(nullif(t ->> 'type', ''), 'Community Call'),
              coalesce(nullif(t ->> 'platform', ''), 'Zoom'), ds, coalesce(t ->> 'time', ''), coalesce(t ->> 'duration', ''),
              coalesce(t ->> 'zoom_url', ''), coalesce(t ->> 'description', ''));
      insert into public.call_template_log (event_date) values (ds);
      made := made || ds;
    end if;
    d := d + 7;
  end loop;
  return jsonb_build_object('on', true, 'made', made, 'skipped', skipped);
end $function$;
revoke all on function public.weekly_calls_make() from public, anon, authenticated;

create or replace function public.admin_weekly_calls(k text) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return public.weekly_calls_make();
end $function$;

create or replace function public.cron_weekly_calls(k text) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
begin
  if not public.named_key_ok('cron', k) then raise exception 'bad-key'; end if;
  return public.weekly_calls_make();
end $function$;

-- 3. Application → member in one click.
alter table public.new_member_intake drop constraint if exists new_member_intake_status_check;
alter table public.new_member_intake add constraint new_member_intake_status_check check (status in ('new', 'reviewed', 'approved'));

create or replace function public.admin_intake_approve(k text, row_id uuid) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare r public.new_member_intake; em text; nm text; made_pin boolean := false;
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  select * into r from public.new_member_intake where id = row_id;
  if r.id is null then raise exception 'not-found'; end if;
  em := lower(trim(r.email));
  nm := trim(r.first_name) || ' ' || trim(r.last_name);

  insert into public.authorized_emails (email, name, referred_by)
  values (em, nm, nullif(trim(r.referred_by), ''))
  on conflict (email) do update set name = coalesce(public.authorized_emails.name, excluded.name),
                                    referred_by = coalesce(public.authorized_emails.referred_by, excluded.referred_by);

  -- Map pin goes live right away: Casey just approved this person.
  if not exists (select 1 from public.map_pins where lower(owner_email) = em) then
    insert into public.map_pins (name, location, approved, owner_email) values (nm, r.location, true, em);
    made_pin := true;
  end if;

  update public.new_member_intake set status = 'approved' where id = row_id;
  return jsonb_build_object('email', em, 'name', nm, 'pin', made_pin);
end $function$;

-- Their Directory form starts filled in from the approved application (no row is made,
-- so nothing lands in Approvals until they press Submit).
create or replace function public.my_profile_draft() returns jsonb
language sql stable security definer set search_path to 'public' as $function$
  select case when not public.is_member() then null else (
    select jsonb_build_object('location', i.location, 'website', i.website, 'bio', left(i.about_business, 600), 'business', i.business_name)
      from public.new_member_intake i where lower(trim(i.email)) = public.my_email() and i.status = 'approved'
     order by i.created_at desc limit 1) end
$function$;
revoke all on function public.my_profile_draft() from public, anon;
grant execute on function public.my_profile_draft() to authenticated;

-- 4. Page views (members only) for the admin Overview and the activity tab.
create table if not exists public.page_views (
  id bigint generated always as identity primary key,
  email text not null,
  path text not null check (char_length(path) <= 200),
  recording_id uuid,
  at timestamptz not null default now()
);
create index if not exists page_views_at_idx on public.page_views (at desc);
create index if not exists page_views_email_idx on public.page_views (email);
alter table public.page_views enable row level security;
revoke all on public.page_views from anon, authenticated;

create or replace function public.log_view(p_path text, p_recording uuid default null) returns void
language plpgsql security definer set search_path to 'public' as $function$
begin
  if not public.is_member() then return; end if;
  -- One row per member, page and recording per 10 minutes (refreshes don't count twice).
  if exists (select 1 from public.page_views where email = public.my_email() and path = left(p_path, 200)
               and recording_id is not distinct from p_recording and at > now() - interval '10 minutes') then return; end if;
  insert into public.page_views (email, path, recording_id) values (public.my_email(), left(p_path, 200), p_recording);
end $function$;

create or replace function public.admin_page_stats(k text, p_days int default 30) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare since timestamptz := now() - make_interval(days => least(greatest(p_days, 1), 365));
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return jsonb_build_object(
    'days', p_days,
    'views', (select count(*) from public.page_views where at > since),
    'people', (select count(distinct email) from public.page_views where at > since),
    'pages', coalesce((select jsonb_agg(x order by x.views desc) from (
        select path, count(*) as views, count(distinct email) as people from public.page_views
         where at > since group by path order by count(*) desc limit 10) x), '[]'::jsonb),
    'recordings', coalesce((select jsonb_agg(x order by x.people desc, x.views desc) from (
        select v.recording_id as id, r.title, count(*) as views, count(distinct v.email) as people
          from public.page_views v join public.recordings r on r.id = v.recording_id
         where v.at > since group by v.recording_id, r.title order by count(distinct v.email) desc, count(*) desc limit 8) x), '[]'::jsonb),
    'by_day', coalesce((select jsonb_agg(x order by x.day) from (
        select to_char((at at time zone 'America/New_York')::date, 'YYYY-MM-DD') as day, count(distinct email) as people
          from public.page_views where at > since group by 1) x), '[]'::jsonb)
  );
end $function$;

-- 5. Photo uploads: only signed-in members, images only, 5 MB max.
drop policy if exists "allow public uploads n2mp78_0" on storage.objects;
drop policy if exists "members upload photos" on storage.objects;
create policy "members upload photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'member-photos' and public.is_member());
update storage.buckets set file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif']
 where id = 'member-photos';

-- Grants
revoke all on function public.admin_weekly_calls(text), public.cron_weekly_calls(text), public.admin_intake_approve(text, uuid),
  public.admin_page_stats(text, int), public.log_view(text, uuid) from public;
grant execute on function public.admin_weekly_calls(text), public.cron_weekly_calls(text), public.admin_intake_approve(text, uuid),
  public.admin_page_stats(text, int) to anon, authenticated;
grant execute on function public.log_view(text, uuid) to authenticated;
revoke execute on function public.log_view(text, uuid) from anon;
