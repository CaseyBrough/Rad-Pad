-- Undo 2026-12-03-intake-interviews.sql. Deletes all invites and the activity log.
drop function if exists public.intake_log_received(uuid, boolean), public.admin_intake_invite(text, uuid, timestamptz[], int, text),
  public.admin_intake_log(text, uuid, text, text, boolean), public.admin_intake_history(text, uuid),
  public.interview_get(text), public.interview_book(text, timestamptz), public.interview_log_email(text, text, boolean);
drop table if exists public.intake_events;
drop table if exists public.intake_interviews;
update public.new_member_intake set status = 'reviewed' where status = 'interview';
alter table public.new_member_intake drop constraint if exists new_member_intake_status_check;
alter table public.new_member_intake add constraint new_member_intake_status_check check (status in ('new', 'reviewed', 'approved'));
create or replace function public.intake_set_status(k text, row_id uuid, new_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  if new_status not in ('new', 'reviewed') then raise exception 'bad-status'; end if;
  update public.new_member_intake set status = new_status where id = row_id;
end $$;
