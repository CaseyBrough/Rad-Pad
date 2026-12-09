-- Member email blasts: one occasion email to the whole login list, sent over
-- as many days as it takes so blasts never use more than 55 emails a US Eastern
-- day (Resend free plan = 100/day for everything; the rest stays free for
-- sign-in, bookings and reminders).
-- Additive. Rollback: 2026-12-09-member-blasts-ROLLBACK.sql
-- Checks:   2026-12-09-member-blasts-checks.sql
--
-- Privacy: both tables are closed to the public key. Access goes through
-- functions that check the admin passphrase (or the cron key).
-- BLAST_DAILY_CAP in lib/blast.js must equal the 55 in blast_claim_internal.

create table if not exists public.email_sends (
  id uuid primary key default gen_random_uuid(),
  announcement_id text,
  occasion text not null check (occasion in ('plain', 'end_of_year', 'anniversary', 'milestone', 'holiday')),
  holiday text check (holiday is null or char_length(holiday) <= 40),
  subject text not null check (char_length(subject) between 1 and 200),
  message text not null check (char_length(message) between 1 and 5000),
  button text not null default 'hub' check (button in ('rsvp', 'hub')),
  event jsonb,
  total int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.email_sends enable row level security;
revoke all on public.email_sends from anon, authenticated;

create table if not exists public.email_send_recipients (
  send_id uuid not null references public.email_sends(id) on delete cascade,
  email text not null,
  name text,
  claimed_at timestamptz,
  sent_at timestamptz,
  error text check (error is null or char_length(error) <= 500),
  primary key (send_id, email)
);
create index if not exists email_send_recipients_sent on public.email_send_recipients (sent_at) where sent_at is not null;
create index if not exists email_send_recipients_open on public.email_send_recipients (send_id) where sent_at is null;
alter table public.email_send_recipients enable row level security;
revoke all on public.email_send_recipients from anon, authenticated;

-- Admin passphrase or cron key, without the 1s wait when the first one misses.
create or replace function public.blast_key_ok(k text)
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

-- Create a send and one recipient row per login-list address (lower, trimmed).
create or replace function public.admin_blast_create_internal(p_announcement text, p_occasion text, p_holiday text,
  p_subject text, p_message text, p_button text, p_event jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare sid uuid; n int;
begin
  insert into public.email_sends (announcement_id, occasion, holiday, subject, message, button, event)
  values (p_announcement, p_occasion, p_holiday, p_subject, p_message, coalesce(p_button, 'hub'), p_event)
  returning id into sid;
  insert into public.email_send_recipients (send_id, email, name)
  select distinct on (lower(trim(email))) sid, lower(trim(email)), name
    from public.authorized_emails
   where email is not null and trim(email) <> ''
   order by lower(trim(email)), created_at;
  get diagnostics n = row_count;
  update public.email_sends set total = n where id = sid;
  return jsonb_build_object('id', sid, 'total', n);
end $$;

create or replace function public.admin_blast_create(k text, p_announcement text, p_occasion text, p_holiday text,
  p_subject text, p_message text, p_button text, p_event jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return public.admin_blast_create_internal(p_announcement, p_occasion, p_holiday, p_subject, p_message, p_button, p_event);
end $$;

-- Claim the next rows to send for one send, within today's cap of 55 (all
-- sends, US Eastern date). Scheduled (cron) claims skip a send that already
-- went out today. Claimed rows are held for 10 minutes so two callers never
-- get the same row.
create or replace function public.blast_claim_internal(p_send uuid, p_scheduled boolean)
returns table (email text, name text) language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  today date := (now() at time zone 'America/New_York')::date;
  used int;
  quota int;
begin
  perform pg_advisory_xact_lock(hashtext('email_blast_claim'));
  if p_scheduled and exists (
    select 1 from public.email_send_recipients r
     where r.send_id = p_send and r.sent_at is not null
       and (r.sent_at at time zone 'America/New_York')::date = today) then
    return;
  end if;
  select count(*) into used from public.email_send_recipients r
   where (r.sent_at is not null and (r.sent_at at time zone 'America/New_York')::date = today)
      or (r.sent_at is null and r.claimed_at > now() - interval '10 minutes');
  quota := greatest(0, 55 - used);
  if quota = 0 then return; end if;
  return query
    with pick as (
      select r.send_id, r.email from public.email_send_recipients r
       where r.send_id = p_send and r.sent_at is null
         and (r.claimed_at is null or r.claimed_at <= now() - interval '10 minutes')
       order by r.email limit quota for update skip locked
    ), upd as (
      update public.email_send_recipients u set claimed_at = now()
        from pick where u.send_id = pick.send_id and u.email = pick.email
      returning u.email, u.name
    )
    select upd.email, upd.name from upd;
end $$;

create or replace function public.blast_claim(k text, p_send uuid, p_scheduled boolean)
returns table (email text, name text) language plpgsql security definer set search_path = public as $$
begin
  if not public.blast_key_ok(k) then raise exception 'bad-key'; end if;
  return query select * from public.blast_claim_internal(p_send, p_scheduled);
end $$;

-- Record a batch: null error = sent; otherwise keep it unsent with the error.
create or replace function public.blast_mark_internal(p_send uuid, p_emails text[], p_error text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_error is null then
    update public.email_send_recipients set sent_at = now(), error = null, claimed_at = null
     where send_id = p_send and email = any(p_emails) and sent_at is null;
  else
    update public.email_send_recipients set error = left(p_error, 500), claimed_at = null
     where send_id = p_send and email = any(p_emails) and sent_at is null;
  end if;
end $$;

create or replace function public.blast_mark(k text, p_send uuid, p_emails text[], p_error text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.blast_key_ok(k) then raise exception 'bad-key'; end if;
  perform public.blast_mark_internal(p_send, p_emails, p_error);
end $$;

create or replace function public.blast_get(k text, p_send uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.blast_key_ok(k) then raise exception 'bad-key'; end if;
  return (select to_jsonb(s) from public.email_sends s where s.id = p_send);
end $$;

-- Sends that still have someone to email, oldest first (for the cron).
create or replace function public.blast_due(k text)
returns setof uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.blast_key_ok(k) then raise exception 'bad-key'; end if;
  return query
    select s.id from public.email_sends s
     where exists (select 1 from public.email_send_recipients r where r.send_id = s.id and r.sent_at is null)
     order by s.created_at;
end $$;

create or replace function public.admin_blast_status(k text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'America/New_York')::date;
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return jsonb_build_object(
    'sent_today', (select count(*) from public.email_send_recipients r
                    where r.sent_at is not null and (r.sent_at at time zone 'America/New_York')::date = today),
    'sends', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'announcement_id', s.announcement_id, 'occasion', s.occasion, 'total', s.total,
               'sent', (select count(*) from public.email_send_recipients r where r.send_id = s.id and r.sent_at is not null),
               'failed', (select count(*) from public.email_send_recipients r where r.send_id = s.id and r.sent_at is null and r.error is not null),
               'last_error', (select r.error from public.email_send_recipients r where r.send_id = s.id and r.sent_at is null and r.error is not null limit 1),
               'created_at', s.created_at) order by s.created_at desc)
        from public.email_sends s), '[]'::jsonb)
  );
end $$;

-- Only the keyed functions are callable from the site. The _internal ones and
-- blast_key_ok stay owner-only.
revoke all on function public.blast_key_ok(text),
  public.admin_blast_create_internal(text, text, text, text, text, text, jsonb),
  public.blast_claim_internal(uuid, boolean),
  public.blast_mark_internal(uuid, text[], text),
  public.admin_blast_create(text, text, text, text, text, text, text, jsonb),
  public.blast_claim(text, uuid, boolean),
  public.blast_mark(text, uuid, text[], text),
  public.blast_get(text, uuid),
  public.blast_due(text),
  public.admin_blast_status(text)
  from public, anon, authenticated;
grant execute on function public.admin_blast_create(text, text, text, text, text, text, text, jsonb),
  public.blast_claim(text, uuid, boolean),
  public.blast_mark(text, uuid, text[], text),
  public.blast_get(text, uuid),
  public.blast_due(text),
  public.admin_blast_status(text)
  to anon, authenticated;
