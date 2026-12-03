-- Application next steps: interview invites with bookable times, plus an
-- activity log per application (emails sent, interview booked).
-- Additive. Rollback: 2026-12-03-intake-interviews-ROLLBACK.sql
--
-- Privacy: like new_member_intake, both tables are closed to the public key.
-- Admin access goes through functions that check the admin passphrase. The
-- applicant reaches only their own invite, by its random token.

-- 1. New status between "reviewed" and "approved".
alter table public.new_member_intake drop constraint if exists new_member_intake_status_check;
alter table public.new_member_intake add constraint new_member_intake_status_check
  check (status in ('new', 'reviewed', 'interview', 'approved'));

create or replace function public.intake_set_status(k text, row_id uuid, new_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  if new_status not in ('new', 'reviewed', 'interview') then raise exception 'bad-status'; end if;
  update public.new_member_intake set status = new_status where id = row_id;
end $$;

-- 2. Interview invites. One open invite per application: sending a new one
--    replaces an unbooked one.
create table if not exists public.intake_interviews (
  id uuid primary key default gen_random_uuid(),
  intake_id uuid not null references public.new_member_intake(id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  slots timestamptz[] not null check (cardinality(slots) between 1 and 8),
  duration_min int not null default 30 check (duration_min between 10 and 120),
  zoom_url text check (zoom_url is null or char_length(zoom_url) <= 500),
  booked_at timestamptz,
  booked_on timestamptz,
  created_at timestamptz not null default now()
);
-- Two applicants can't take the same time.
create unique index if not exists intake_interviews_one_per_time on public.intake_interviews (booked_at) where booked_at is not null;
alter table public.intake_interviews enable row level security;
revoke all on public.intake_interviews from anon, authenticated;

-- 3. Activity log.
create table if not exists public.intake_events (
  id bigserial primary key,
  intake_id uuid not null references public.new_member_intake(id) on delete cascade,
  kind text not null check (kind in ('email_received', 'email_next_steps', 'booked', 'email_booking_confirmation', 'email_booking_alert')),
  detail text check (detail is null or char_length(detail) <= 500),
  ok boolean not null default true,
  at timestamptz not null default now()
);
create index if not exists intake_events_intake on public.intake_events (intake_id, at);
alter table public.intake_events enable row level security;
revoke all on public.intake_events from anon, authenticated;

-- 4. Public form route logs its "we got it" email once, right after the insert.
create or replace function public.intake_log_received(row_id uuid, sent boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.new_member_intake where id = row_id and created_at > now() - interval '10 minutes') then return; end if;
  if exists (select 1 from public.intake_events where intake_id = row_id and kind = 'email_received') then return; end if;
  insert into public.intake_events (intake_id, kind, detail, ok) values (row_id, 'email_received', 'We got your Rad Pad application', sent);
end $$;

-- 5. Admin: create the invite (replacing an unbooked one) and mark the
--    application "interview". Returns what the email needs.
create or replace function public.admin_intake_invite(k text, row_id uuid, p_slots timestamptz[], p_duration int, p_zoom text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.new_member_intake; tok text;
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  select * into r from public.new_member_intake where id = row_id;
  if r.id is null then raise exception 'not-found'; end if;
  if exists (select 1 from public.intake_interviews where intake_id = row_id and booked_at is not null and booked_at > now()) then
    raise exception 'already-booked';
  end if;
  if p_slots is null or cardinality(p_slots) = 0 then raise exception 'no-slots'; end if;
  if exists (select 1 from unnest(p_slots) s where s < now()) then raise exception 'slot-in-past'; end if;
  delete from public.intake_interviews where intake_id = row_id and booked_at is null;
  insert into public.intake_interviews (intake_id, slots, duration_min, zoom_url)
  values (row_id, (select array_agg(distinct s order by s) from unnest(p_slots) s), coalesce(p_duration, 30), nullif(trim(p_zoom), ''))
  returning token into tok;
  if r.status <> 'approved' then update public.new_member_intake set status = 'interview' where id = row_id; end if;
  return jsonb_build_object('token', tok, 'email', r.email, 'first_name', r.first_name, 'last_name', r.last_name, 'business_name', r.business_name);
end $$;

create or replace function public.admin_intake_log(k text, row_id uuid, p_kind text, p_detail text, p_ok boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  insert into public.intake_events (intake_id, kind, detail, ok) values (row_id, p_kind, left(p_detail, 500), coalesce(p_ok, true));
end $$;

-- Activity + current invite for one application.
create or replace function public.admin_intake_history(k text, row_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return jsonb_build_object(
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'detail', detail, 'ok', ok, 'at', at) order by at)
                        from public.intake_events where intake_id = row_id), '[]'::jsonb),
    'interview', (select jsonb_build_object('slots', slots, 'duration_min', duration_min, 'zoom_url', zoom_url,
                                            'booked_at', booked_at, 'booked_on', booked_on, 'token', token, 'created_at', created_at)
                  from public.intake_interviews where intake_id = row_id order by created_at desc limit 1)
  );
end $$;

-- 6. Applicant side, by token. Times another applicant booked are left out.
create or replace function public.interview_get(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.intake_interviews; r public.new_member_intake;
begin
  select * into i from public.intake_interviews where token = p_token;
  if i.id is null then return null; end if;
  select * into r from public.new_member_intake where id = i.intake_id;
  return jsonb_build_object(
    'first_name', r.first_name,
    'duration_min', i.duration_min,
    'booked_at', i.booked_at,
    'zoom_url', case when i.booked_at is not null then i.zoom_url end,
    'slots', coalesce((select jsonb_agg(s order by s) from unnest(i.slots) s
                       where s > now() + interval '1 hour'
                         and not exists (select 1 from public.intake_interviews o where o.booked_at = s and o.id <> i.id)), '[]'::jsonb)
  );
end $$;

create or replace function public.interview_book(p_token text, p_slot timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.intake_interviews; r public.new_member_intake;
begin
  select * into i from public.intake_interviews where token = p_token for update;
  if i.id is null then raise exception 'not-found'; end if;
  if i.booked_at is not null then raise exception 'already-booked'; end if;
  if not (p_slot = any(i.slots)) then raise exception 'not-offered'; end if;
  if p_slot <= now() + interval '1 hour' then raise exception 'too-late'; end if;
  begin
    update public.intake_interviews set booked_at = p_slot, booked_on = now() where id = i.id;
  exception when unique_violation then raise exception 'slot-taken';
  end;
  select * into r from public.new_member_intake where id = i.intake_id;
  insert into public.intake_events (intake_id, kind, detail) values (i.intake_id, 'booked', to_char(p_slot at time zone 'America/New_York', 'Dy Mon DD, HH12:MI AM') || ' ET');
  return jsonb_build_object('intake_id', r.id, 'email', r.email, 'first_name', r.first_name, 'last_name', r.last_name,
                            'business_name', r.business_name, 'booked_at', p_slot, 'duration_min', i.duration_min, 'zoom_url', i.zoom_url);
end $$;

-- The booking route logs its two emails. Only for a booked invite, only these kinds.
create or replace function public.interview_log_email(p_token text, p_kind text, p_ok boolean)
returns void language plpgsql security definer set search_path = public as $$
declare i public.intake_interviews;
begin
  if p_kind not in ('email_booking_confirmation', 'email_booking_alert') then raise exception 'bad-kind'; end if;
  select * into i from public.intake_interviews where token = p_token and booked_at is not null;
  if i.id is null then return; end if;
  if exists (select 1 from public.intake_events where intake_id = i.intake_id and kind = p_kind and at > i.booked_on - interval '1 minute') then return; end if;
  insert into public.intake_events (intake_id, kind, ok) values (i.intake_id, p_kind, coalesce(p_ok, false));
end $$;

-- 7. Grants.
revoke all on function public.intake_log_received(uuid, boolean), public.admin_intake_invite(text, uuid, timestamptz[], int, text),
  public.admin_intake_log(text, uuid, text, text, boolean), public.admin_intake_history(text, uuid),
  public.interview_get(text), public.interview_book(text, timestamptz), public.interview_log_email(text, text, boolean) from public;
grant execute on function public.intake_log_received(uuid, boolean), public.admin_intake_invite(text, uuid, timestamptz[], int, text),
  public.admin_intake_log(text, uuid, text, text, boolean), public.admin_intake_history(text, uuid),
  public.interview_get(text), public.interview_book(text, timestamptz), public.interview_log_email(text, text, boolean) to anon, authenticated;
