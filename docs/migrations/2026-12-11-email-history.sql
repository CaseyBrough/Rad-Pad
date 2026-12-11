-- Email history for the Announcements tab. Additive: replaces admin_blast_status
-- so each send also reports its subject, when it last went out, and how many
-- went out per day. Emails sent without a Bulletin Board post (announcement_id
-- null) already work; this lets the admin list show them.
-- Rollback: re-run admin_blast_status from 2026-12-09-member-blasts-fix.sql.

create or replace function public.admin_blast_status(k text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'UTC')::date;
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return jsonb_build_object(
    'sent_today', (select count(*) from public.email_send_recipients r
                    where r.sent_at is not null and (r.sent_at at time zone 'UTC')::date = today),
    'sends', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'announcement_id', s.announcement_id, 'occasion', s.occasion,
               'subject', s.subject, 'total', s.total,
               'sent', (select count(*) from public.email_send_recipients r where r.send_id = s.id and r.sent_at is not null),
               'failed', (select count(*) from public.email_send_recipients r where r.send_id = s.id and r.sent_at is null and r.error is not null),
               'last_error', (select r.error from public.email_send_recipients r where r.send_id = s.id and r.sent_at is null and r.error is not null limit 1),
               'last_sent_at', (select max(r.sent_at) from public.email_send_recipients r where r.send_id = s.id),
               'batches', coalesce((select jsonb_agg(jsonb_build_object('at', b.first_at, 'count', b.n) order by b.first_at)
                                      from (select min(r.sent_at) as first_at, count(*) as n from public.email_send_recipients r
                                             where r.send_id = s.id and r.sent_at is not null
                                             group by (r.sent_at at time zone 'UTC')::date) b), '[]'::jsonb),
               'cancelled', s.cancelled_at is not null,
               'created_at', s.created_at) order by s.created_at desc)
        from public.email_sends s), '[]'::jsonb)
  );
end $$;
