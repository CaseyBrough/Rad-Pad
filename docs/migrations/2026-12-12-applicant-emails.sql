-- Applicant emails: saved templates, follow-up emails, and an email log for
-- the New Applications tab. Additive. Rollback: 2026-12-12-applicant-emails-ROLLBACK.sql
--
-- Privacy: like the other intake tables, templates are closed to the public
-- key and reached only through functions that check the admin passphrase
-- (site_settings is publicly writable, so applicant email copy can't live there).

-- 1. Follow-up emails get their own kind in the activity log.
alter table public.intake_events drop constraint if exists intake_events_kind_check;
alter table public.intake_events add constraint intake_events_kind_check
  check (kind in ('email_received', 'email_next_steps', 'email_follow_up', 'booked', 'zoom_meeting',
                  'email_booking_confirmation', 'email_booking_alert'));

-- 2. Saved email templates: the interview email, a plain follow-up and a
--    "reminder to book". Bodies use merge fields like {first_name}.
create table if not exists public.intake_email_templates (
  key text primary key check (key in ('next_steps', 'follow_up', 'reminder')),
  subject text not null check (char_length(subject) between 1 and 200),
  body text not null check (char_length(body) between 1 and 5000),
  updated_at timestamptz not null default now()
);
alter table public.intake_email_templates enable row level security;
revoke all on public.intake_email_templates from anon, authenticated;

create or replace function public.admin_intake_templates(k text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return coalesce((select jsonb_object_agg(key, jsonb_build_object('subject', subject, 'body', body, 'updated_at', updated_at))
                   from public.intake_email_templates), '{}'::jsonb);
end $$;

-- Saves one template. Null subject and body deletes it (back to the built-in text).
create or replace function public.admin_intake_template_save(k text, p_key text, p_subject text, p_body text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  if p_subject is null and p_body is null then
    delete from public.intake_email_templates where key = p_key;
    return;
  end if;
  insert into public.intake_email_templates (key, subject, body, updated_at)
  values (p_key, trim(p_subject), trim(p_body), now())
  on conflict (key) do update set subject = excluded.subject, body = excluded.body, updated_at = now();
end $$;

-- 3. Every email sent to applicants, newest first, for the tab's email log.
create or replace function public.admin_intake_email_log(k text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return coalesce((
    select jsonb_agg(x order by x->>'at' desc) from (
      select jsonb_build_object('intake_id', e.intake_id, 'kind', e.kind, 'detail', e.detail, 'ok', e.ok, 'at', e.at,
                                'name', trim(r.first_name || ' ' || r.last_name), 'email', r.email) x
        from public.intake_events e join public.new_member_intake r on r.id = e.intake_id
       where e.kind in ('email_received', 'email_next_steps', 'email_follow_up', 'email_booking_confirmation')
       order by e.at desc limit 200) t), '[]'::jsonb);
end $$;

-- 4. Latest invite per application, so the list can flag "times sent, not booked".
create or replace function public.admin_intake_invites(k text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return coalesce((
    select jsonb_object_agg(i.intake_id, jsonb_build_object('created_at', i.created_at, 'booked_at', i.booked_at, 'token', i.token,
             'last_email', (select max(e.at) from public.intake_events e where e.intake_id = i.intake_id and e.kind in ('email_next_steps', 'email_follow_up') and e.ok)))
      from (select distinct on (intake_id) * from public.intake_interviews order by intake_id, created_at desc) i), '{}'::jsonb);
end $$;

revoke all on function public.admin_intake_templates(text), public.admin_intake_template_save(text, text, text, text),
  public.admin_intake_email_log(text), public.admin_intake_invites(text) from public;
grant execute on function public.admin_intake_templates(text), public.admin_intake_template_save(text, text, text, text),
  public.admin_intake_email_log(text), public.admin_intake_invites(text) to anon, authenticated;
