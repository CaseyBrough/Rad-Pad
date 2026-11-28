-- Phase 3: call notes, RSVPs, topic box, morning reminders, weekly digest (additive).
-- New tables have RLS on and NO policies or grants: members and the admin reach
-- them only through the security-definer functions below.

alter table public.recordings add column if not exists notes jsonb;
alter table public.events add column if not exists reminded_at timestamptz;

create table if not exists public.recording_transcripts (
  recording_id uuid primary key references public.recordings(id) on delete cascade,
  body text not null,
  source text,
  fetched_at timestamptz not null default now()
);
create table if not exists public.call_rsvps (
  event_id uuid not null references public.events(id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  primary key (event_id, email)
);
create table if not exists public.call_topics (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  email text not null,
  body text not null check (char_length(body) between 3 and 500),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.call_topic_votes (
  topic_id uuid not null references public.call_topics(id) on delete cascade,
  email text not null,
  primary key (topic_id, email)
);
alter table public.recording_transcripts enable row level security;
alter table public.call_rsvps enable row level security;
alter table public.call_topics enable row level security;
alter table public.call_topic_votes enable row level security;

-- A named key other than the admin passphrase (used for the reminder cron).
create or replace function public.named_key_ok(p_name text, k text) returns boolean
language plpgsql security definer set search_path = public as $$
declare r public.admin_keys;
begin
  select * into r from public.admin_keys where name = p_name;
  if r.name is null then return false; end if;
  if encode(sha256(convert_to(r.salt || coalesce(k, ''), 'UTF8')), 'hex') = r.hash then return true; end if;
  perform pg_sleep(1);
  return false;
end $$;

create or replace function public.my_email() returns text
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

-- ── Members ────────────────────────────────────────────────────────────────
-- Who's going and the topic box for a set of calls. Names and photos only.
create or replace function public.call_social(p_event_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare em text := public.my_email(); out jsonb;
begin
  if not public.is_member() then return null; end if;
  select coalesce(jsonb_object_agg(e.id, jsonb_build_object(
      'going', (select count(*) from public.call_rsvps r where r.event_id = e.id),
      'me', exists (select 1 from public.call_rsvps r where r.event_id = e.id and r.email = em),
      'faces', coalesce((select jsonb_agg(f) from (
          select a.name, (select m.photo_url from public.members m where m.approved and lower(m.owner_email) = r.email and coalesce(m.photo_url, '') <> '' limit 1) as photo
            from public.call_rsvps r left join public.authorized_emails a on lower(a.email) = r.email
           where r.event_id = e.id order by r.created_at limit 10) f), '[]'::jsonb),
      'topics', coalesce((select jsonb_agg(t order by t.votes desc, t.created_at) from (
          select c.id, c.body, c.created_at,
                 (select count(*) from public.call_topic_votes v where v.topic_id = c.id) as votes,
                 exists (select 1 from public.call_topic_votes v where v.topic_id = c.id and v.email = em) as voted,
                 c.email = em as mine,
                 split_part(coalesce((select a.name from public.authorized_emails a where lower(a.email) = c.email), ''), ' ', 1) as by
            from public.call_topics c where c.event_id = e.id and not c.hidden) t), '[]'::jsonb)
    )), '{}'::jsonb) into out
  from public.events e where e.id = any (p_event_ids);
  return out;
end $$;

create or replace function public.rsvp_toggle(p_event uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare em text := public.my_email();
begin
  if not public.is_member() then raise exception 'not-member'; end if;
  if exists (select 1 from public.call_rsvps where event_id = p_event and email = em) then
    delete from public.call_rsvps where event_id = p_event and email = em; return false;
  end if;
  insert into public.call_rsvps(event_id, email) values (p_event, em); return true;
end $$;

create or replace function public.topic_add(p_event uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare em text := public.my_email(); new_id uuid;
begin
  if not public.is_member() then raise exception 'not-member'; end if;
  if (select count(*) from public.call_topics where event_id = p_event and email = em) >= 3 then raise exception 'too-many'; end if;
  insert into public.call_topics(event_id, email, body) values (p_event, em, trim(p_body)) returning id into new_id;
  insert into public.call_topic_votes(topic_id, email) values (new_id, em);
  return new_id;
end $$;

create or replace function public.topic_vote(p_topic uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare em text := public.my_email();
begin
  if not public.is_member() then raise exception 'not-member'; end if;
  if exists (select 1 from public.call_topic_votes where topic_id = p_topic and email = em) then
    delete from public.call_topic_votes where topic_id = p_topic and email = em; return false;
  end if;
  insert into public.call_topic_votes(topic_id, email) values (p_topic, em); return true;
end $$;

create or replace function public.topic_remove(p_topic uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'not-member'; end if;
  delete from public.call_topics where id = p_topic and email = public.my_email();
end $$;

-- ── Admin ──────────────────────────────────────────────────────────────────
create or replace function public.admin_call_social(k text, p_event uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return jsonb_build_object(
    'rsvps', coalesce((select jsonb_agg(jsonb_build_object('email', r.email, 'name', a.name) order by r.created_at)
                         from public.call_rsvps r left join public.authorized_emails a on lower(a.email) = r.email where r.event_id = p_event), '[]'::jsonb),
    'topics', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body, 'hidden', c.hidden, 'name', a.name,
                         'votes', (select count(*) from public.call_topic_votes v where v.topic_id = c.id)) order by c.created_at)
                         from public.call_topics c left join public.authorized_emails a on lower(a.email) = c.email where c.event_id = p_event), '[]'::jsonb));
end $$;

create or replace function public.admin_topic_hide(k text, p_topic uuid, p_hidden boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  update public.call_topics set hidden = p_hidden where id = p_topic;
end $$;

-- Which recordings already have a transcript stored (no text, just ids + size).
create or replace function public.admin_transcripts(k text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return coalesce((select jsonb_object_agg(recording_id, jsonb_build_object('words', array_length(regexp_split_to_array(body, '\s+'), 1), 'source', source))
                     from public.recording_transcripts), '{}'::jsonb);
end $$;

create or replace function public.admin_transcript_get(k text, p_recording uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return (select body from public.recording_transcripts where recording_id = p_recording);
end $$;

create or replace function public.admin_transcript_put(k text, p_recording uuid, p_body text, p_source text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  insert into public.recording_transcripts(recording_id, body, source) values (p_recording, p_body, p_source)
  on conflict (recording_id) do update set body = excluded.body, source = excluded.source, fetched_at = now();
end $$;

create or replace function public.admin_set_notes(k text, p_recording uuid, p_notes jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  update public.recordings set notes = p_notes where id = p_recording;
end $$;

-- ── Morning reminders (cron key) ───────────────────────────────────────────
-- Today's calls (US Eastern date) that have a time and haven't been reminded yet,
-- with the members who said they're going.
create or replace function public.reminder_due(k text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.named_key_ok('cron', k) then raise exception 'bad-key'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('event', to_jsonb(e),
      'going', coalesce((select jsonb_agg(jsonb_build_object('email', r.email, 'name', a.name))
                          from public.call_rsvps r left join public.authorized_emails a on lower(a.email) = r.email where r.event_id = e.id), '[]'::jsonb),
      'topics', coalesce((select jsonb_agg(t.body) from (select c.body from public.call_topics c where c.event_id = e.id and not c.hidden
                          order by (select count(*) from public.call_topic_votes v where v.topic_id = c.id) desc limit 3) t), '[]'::jsonb)))
    from public.events e
   where e.event_date = (now() at time zone 'America/New_York')::date::text
     and coalesce(trim(e.time), '') <> '' and e.reminded_at is null), '[]'::jsonb);
end $$;

create or replace function public.reminder_mark(k text, p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.named_key_ok('cron', k) then raise exception 'bad-key'; end if;
  update public.events set reminded_at = now() where id = p_event;
end $$;

-- Execute rights: members' functions to authenticated; admin/cron to anon too (they check a key).
revoke all on function public.named_key_ok(text, text) from public;
revoke all on function public.my_email() from public;
grant execute on function public.my_email() to authenticated;
revoke all on function public.call_social(uuid[]) from public;
revoke all on function public.rsvp_toggle(uuid) from public;
revoke all on function public.topic_add(uuid, text) from public;
revoke all on function public.topic_vote(uuid) from public;
revoke all on function public.topic_remove(uuid) from public;
grant execute on function public.call_social(uuid[]) to authenticated;
grant execute on function public.rsvp_toggle(uuid) to authenticated;
grant execute on function public.topic_add(uuid, text) to authenticated;
grant execute on function public.topic_vote(uuid) to authenticated;
grant execute on function public.topic_remove(uuid) to authenticated;
revoke all on function public.admin_call_social(text, uuid) from public;
revoke all on function public.admin_topic_hide(text, uuid, boolean) from public;
revoke all on function public.admin_transcripts(text) from public;
revoke all on function public.admin_transcript_get(text, uuid) from public;
revoke all on function public.admin_transcript_put(text, uuid, text, text) from public;
revoke all on function public.admin_set_notes(text, uuid, jsonb) from public;
revoke all on function public.reminder_due(text) from public;
revoke all on function public.reminder_mark(text, uuid) from public;
grant execute on function public.admin_call_social(text, uuid) to anon, authenticated;
grant execute on function public.admin_topic_hide(text, uuid, boolean) to anon, authenticated;
grant execute on function public.admin_transcripts(text) to anon, authenticated;
grant execute on function public.admin_transcript_get(text, uuid) to anon, authenticated;
grant execute on function public.admin_transcript_put(text, uuid, text, text) to anon, authenticated;
grant execute on function public.admin_set_notes(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.reminder_due(text) to anon, authenticated;
grant execute on function public.reminder_mark(text, uuid) to anon, authenticated;

-- Members and the admin reach these only through the functions above.
revoke all on public.call_rsvps, public.call_topics, public.call_topic_votes, public.recording_transcripts from anon, authenticated;
