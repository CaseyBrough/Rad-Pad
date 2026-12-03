-- Private Zoom meeting per booked interview (lib/zoom.js). Additive.
-- Rollback: drop function public.interview_set_meeting(text, text, text);
--           alter table public.intake_interviews drop column zoom_meeting_id;
--           (and restore the kind check from 2026-12-03-intake-interviews.sql)

alter table public.intake_interviews add column if not exists zoom_meeting_id text;

alter table public.intake_events drop constraint if exists intake_events_kind_check;
alter table public.intake_events add constraint intake_events_kind_check
  check (kind in ('email_received', 'email_next_steps', 'booked', 'zoom_meeting', 'email_booking_confirmation', 'email_booking_alert'));

-- Called by /api/interview-book right after a booking. Only sets the meeting
-- once, only on a booked invite. ok=false logs a failed attempt.
create or replace function public.interview_set_meeting(p_token text, p_meeting_id text, p_join_url text)
returns void language plpgsql security definer set search_path = public as $$
declare i public.intake_interviews;
begin
  select * into i from public.intake_interviews where token = p_token and booked_at is not null for update;
  if i.id is null or i.zoom_meeting_id is not null then return; end if;
  if p_meeting_id is null or p_join_url is null then
    insert into public.intake_events (intake_id, kind, detail, ok) values (i.intake_id, 'zoom_meeting', 'Couldn’t create the Zoom meeting', false);
    update public.intake_interviews set zoom_url = null where id = i.id;
    return;
  end if;
  if char_length(p_join_url) > 500 or p_join_url !~ '^https://' then raise exception 'bad-url'; end if;
  update public.intake_interviews set zoom_meeting_id = left(p_meeting_id, 40), zoom_url = p_join_url where id = i.id;
  insert into public.intake_events (intake_id, kind, detail) values (i.intake_id, 'zoom_meeting', 'Private Zoom meeting ' || left(p_meeting_id, 40));
end $$;
revoke all on function public.interview_set_meeting(text, text, text) from public;
grant execute on function public.interview_set_meeting(text, text, text) to anon, authenticated;
