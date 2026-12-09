-- Review fixes for 2026-12-09-member-blasts.sql. Additive.
--   1. The 55/day cap follows the UTC date, the day Resend most likely counts
--      (its docs do not say; a rolling 24h window would still be at risk).
--   2. The cron never resends failed rows. They wait for Retry, and Retry
--      takes only failed rows.
--   3. A send can be stopped (cancelled_at); stopped sends are never claimed.
-- Rollback: 2026-12-09-member-blasts-ROLLBACK.sql (drops everything).

alter table public.email_sends add column if not exists cancelled_at timestamptz;

drop function if exists public.blast_claim(text, uuid, boolean);
drop function if exists public.blast_claim_internal(uuid, boolean);

create or replace function public.blast_claim_internal(p_send uuid, p_scheduled boolean, p_only_failed boolean)
returns table (email text, name text) language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  today date := (now() at time zone 'UTC')::date;
  used int;
  quota int;
begin
  perform pg_advisory_xact_lock(hashtext('email_blast_claim'));
  if exists (select 1 from public.email_sends s where s.id = p_send and s.cancelled_at is not null) then
    return;
  end if;
  if p_scheduled and exists (
    select 1 from public.email_send_recipients r
     where r.send_id = p_send and r.sent_at is not null
       and (r.sent_at at time zone 'UTC')::date = today) then
    return;
  end if;
  select count(*) into used from public.email_send_recipients r
   where (r.sent_at is not null and (r.sent_at at time zone 'UTC')::date = today)
      or (r.sent_at is null and r.claimed_at > now() - interval '10 minutes');
  quota := greatest(0, 55 - used);
  if quota = 0 then return; end if;
  return query
    with pick as (
      select r.send_id, r.email from public.email_send_recipients r
       where r.send_id = p_send and r.sent_at is null
         and (r.claimed_at is null or r.claimed_at <= now() - interval '10 minutes')
         and (case when p_only_failed then r.error is not null
                   when p_scheduled then r.error is null
                   else true end)
       order by r.email limit quota for update skip locked
    ), upd as (
      update public.email_send_recipients u set claimed_at = now()
        from pick where u.send_id = pick.send_id and u.email = pick.email
      returning u.email, u.name
    )
    select upd.email, upd.name from upd;
end $$;

create or replace function public.blast_claim(k text, p_send uuid, p_scheduled boolean, p_only_failed boolean default false)
returns table (email text, name text) language plpgsql security definer set search_path = public as $$
begin
  if not public.blast_key_ok(k) then raise exception 'bad-key'; end if;
  return query select * from public.blast_claim_internal(p_send, p_scheduled, coalesce(p_only_failed, false));
end $$;

-- Sends the cron should work on: not stopped, with queued (not failed) rows.
create or replace function public.blast_due_internal()
returns setof uuid language sql security definer set search_path = public as $$
  select s.id from public.email_sends s
   where s.cancelled_at is null
     and exists (select 1 from public.email_send_recipients r where r.send_id = s.id and r.sent_at is null and r.error is null)
   order by s.created_at;
$$;

create or replace function public.blast_due(k text)
returns setof uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.blast_key_ok(k) then raise exception 'bad-key'; end if;
  return query select * from public.blast_due_internal();
end $$;

create or replace function public.admin_blast_cancel_internal(p_send uuid)
returns void language sql security definer set search_path = public as $$
  update public.email_sends set cancelled_at = coalesce(cancelled_at, now()) where id = p_send;
$$;

create or replace function public.admin_blast_cancel(k text, p_send uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  perform public.admin_blast_cancel_internal(p_send);
end $$;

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
               'id', s.id, 'announcement_id', s.announcement_id, 'occasion', s.occasion, 'total', s.total,
               'sent', (select count(*) from public.email_send_recipients r where r.send_id = s.id and r.sent_at is not null),
               'failed', (select count(*) from public.email_send_recipients r where r.send_id = s.id and r.sent_at is null and r.error is not null),
               'last_error', (select r.error from public.email_send_recipients r where r.send_id = s.id and r.sent_at is null and r.error is not null limit 1),
               'cancelled', s.cancelled_at is not null,
               'created_at', s.created_at) order by s.created_at desc)
        from public.email_sends s), '[]'::jsonb)
  );
end $$;

revoke all on function public.blast_claim_internal(uuid, boolean, boolean),
  public.blast_due_internal(),
  public.admin_blast_cancel_internal(uuid),
  public.blast_claim(text, uuid, boolean, boolean),
  public.admin_blast_cancel(text, uuid)
  from public, anon, authenticated;
grant execute on function public.blast_claim(text, uuid, boolean, boolean),
  public.admin_blast_cancel(text, uuid)
  to anon, authenticated;
