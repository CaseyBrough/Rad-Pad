-- Undo 2026-12-12-applicant-emails.sql. Deletes saved templates and the
-- follow-up entries in the activity log.
drop function if exists public.admin_intake_templates(text), public.admin_intake_template_save(text, text, text, text),
  public.admin_intake_email_log(text), public.admin_intake_invites(text);
drop table if exists public.intake_email_templates;
delete from public.intake_events where kind = 'email_follow_up';
alter table public.intake_events drop constraint if exists intake_events_kind_check;
alter table public.intake_events add constraint intake_events_kind_check
  check (kind in ('email_received', 'email_next_steps', 'booked', 'zoom_meeting', 'email_booking_confirmation', 'email_booking_alert'));
