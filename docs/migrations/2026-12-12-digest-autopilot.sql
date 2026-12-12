-- The member digest on autopilot. Additive.
--   1. The digest goes through the email blast system (occasion 'digest'), so it
--      keeps to the 55-a-day cap and shows up in Email history. Its HTML is
--      built once, when the send is created, and stored on the send.
--   2. digest_schedule (one row): on/off, how often, the next send date and an
--      optional one-off note. Private: only the admin passphrase reads or
--      changes it, never site_settings (which anyone signed in can write).
--   3. The daily cron (cron key) reads the hub content it needs through
--      digest_rows / digest_topics, which take the admin passphrase or the
--      cron key, for five tables only.
-- Starts ON, first send Monday Dec 15 2026, then every 14 days.
-- Rollback: 2026-12-12-digest-autopilot-ROLLBACK.sql

alter table public.email_sends drop constraint if exists email_sends_occasion_check;
alter table public.email_sends add constraint email_sends_occasion_check
  check (occasion in ('plain', 'end_of_year', 'anniversary', 'milestone', 'holiday', 'digest'));
alter table public.email_sends add column if not exists html text;
alter table public.email_sends add column if not exists text_body text;

create table if not exists public.digest_schedule (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  every_days int not null default 14 check (every_days between 7 and 60),
  next_date date,
  intro text check (intro is null or char_length(intro) <= 3000),
  updated_at timestamptz not null default now()
);
alter table public.digest_schedule enable row level security;
revoke all on public.digest_schedule from anon, authenticated;
insert into public.digest_schedule (id, enabled, every_days, next_date)
values (true, true, 14, date '2026-12-15') on conflict (id) do nothing;

-- Admin passphrase or the cron key.
create or replace function public.digest_key_ok(k text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.admin_keys
             where name in ('admin', 'cron')
               and encode(sha256(convert_to(salt || coalesce(k, ''), 'UTF8')), 'hex') = hash) then
    return true;
  end if;
  perform pg_sleep(1);
  return false;
end $$;

-- The five tables the digest is built from.
create or replace function public.digest_rows(k text, p_table text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare out jsonb;
begin
  if not public.digest_key_ok(k) then raise exception 'bad-key'; end if;
  if p_table not in ('events', 'recordings', 'members', 'map_pins', 'links') then raise exception 'bad-table'; end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I t', p_table) into out;
  return out;
end $$;

-- Visible topic suggestions for one call, most votes first. No emails.
create or replace function public.digest_topics(k text, p_event uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.digest_key_ok(k) then raise exception 'bad-key'; end if;
  return coalesce((
    select jsonb_agg(x.body order by x.votes desc, x.created_at)
      from (select c.body, c.created_at, (select count(*) from public.call_topic_votes v where v.topic_id = c.id) as votes
              from public.call_topics c where c.event_id = p_event and not coalesce(c.hidden, false)
             order by 3 desc, c.created_at limit 3) x), '[]'::jsonb);
end $$;

create or replace function public.digest_state_internal()
returns jsonb language sql security definer set search_path = public as $$
  select to_jsonb(d) || jsonb_build_object(
    'today', ((now() at time zone 'America/New_York')::date),
    'last_sent', (select max(s.created_at) from public.email_sends s where s.occasion = 'digest' and s.cancelled_at is null))
  from public.digest_schedule d where d.id;
$$;

create or replace function public.admin_digest_state(k text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return public.digest_state_internal();
end $$;

create or replace function public.admin_digest_set(k text, p_enabled boolean, p_every_days int, p_next_date date, p_intro text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  update public.digest_schedule set
    enabled = coalesce(p_enabled, enabled),
    every_days = coalesce(p_every_days, every_days),
    next_date = coalesce(p_next_date, next_date),
    intro = nullif(trim(coalesce(p_intro, '')), ''),
    updated_at = now()
  where id;
  return public.digest_state_internal();
end $$;

-- For the cron: the schedule when a digest is due today (ET) and none has been
-- created today; otherwise null.
create or replace function public.cron_digest_due(k text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.digest_schedule; today date := (now() at time zone 'America/New_York')::date;
begin
  if not public.named_key_ok('cron', k) then raise exception 'bad-key'; end if;
  select * into d from public.digest_schedule where id;
  if d.id is null or not d.enabled or d.next_date is null or d.next_date > today then return null; end if;
  if exists (select 1 from public.email_sends s where s.occasion = 'digest'
              and (s.created_at at time zone 'America/New_York')::date = today) then return null; end if;
  return to_jsonb(d);
end $$;

-- Moves the next date on by one cycle (from today if it is already past) and
-- clears the one-off note. Used after a send, and by the cron for a quiet
-- fortnight with nothing to report.
create or replace function public.digest_advance_internal()
returns void language sql security definer set search_path = public as $$
  update public.digest_schedule set
    next_date = greatest(coalesce(next_date, (now() at time zone 'America/New_York')::date),
                         (now() at time zone 'America/New_York')::date) + every_days,
    intro = null, updated_at = now()
  where id;
$$;

create or replace function public.cron_digest_skip(k text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.named_key_ok('cron', k) then raise exception 'bad-key'; end if;
  perform public.digest_advance_internal();
end $$;

-- Creates the digest send for the whole login list. The cron (or the admin
-- page) then sends it in batches within the daily cap.
create or replace function public.digest_send_create(k text, p_subject text, p_html text, p_text text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare created jsonb;
begin
  if not public.digest_key_ok(k) then raise exception 'bad-key'; end if;
  if coalesce(p_html, '') = '' then raise exception 'bad-request'; end if;
  created := public.admin_blast_create_internal(null, 'digest', null, left(p_subject, 200),
               left(coalesce(nullif(p_text, ''), p_subject), 5000), 'hub', null);
  update public.email_sends set html = p_html, text_body = p_text where id = (created ->> 'id')::uuid;
  perform public.digest_advance_internal();
  return created;
end $$;

revoke all on function public.digest_key_ok(text), public.digest_state_internal(), public.digest_advance_internal() from anon, authenticated, public;
