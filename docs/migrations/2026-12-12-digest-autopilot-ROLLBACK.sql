-- Undo 2026-12-12-digest-autopilot.sql. Digest sends already made are kept as
-- plain sends so Email history still lists them.
drop function if exists public.digest_send_create(text, text, text, text), public.cron_digest_skip(text),
  public.digest_advance_internal(), public.cron_digest_due(text), public.admin_digest_set(text, boolean, int, date, text),
  public.admin_digest_state(text), public.digest_state_internal(), public.digest_topics(text, uuid),
  public.digest_rows(text, text), public.digest_key_ok(text);
drop table if exists public.digest_schedule;
update public.email_sends set occasion = 'plain' where occasion = 'digest';
alter table public.email_sends drop constraint if exists email_sends_occasion_check;
alter table public.email_sends add constraint email_sends_occasion_check
  check (occasion in ('plain', 'end_of_year', 'anniversary', 'milestone', 'holiday'));
alter table public.email_sends drop column if exists html, drop column if exists text_body;
