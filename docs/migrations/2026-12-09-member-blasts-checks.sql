-- Checks for 2026-12-09-member-blasts.sql. Run as the database owner (Supabase
-- SQL editor or MCP). Everything happens in one transaction that rolls back,
-- so no rows are left behind. Each block raises if its check fails.

begin;

-- Start from empty blast tables inside this transaction.
delete from public.email_sends;

-- A helper: a send with n unsent recipients r0001@test.invalid …
create or replace function pg_temp.mk_send(n int) returns uuid language plpgsql as $$
declare sid uuid;
begin
  insert into public.email_sends (occasion, subject, message, button, total)
  values ('milestone', 'Check', 'Check', 'hub', n) returning id into sid;
  insert into public.email_send_recipients (send_id, email, name)
  select sid, 'r' || lpad(g::text, 4, '0') || '@test.invalid', 'R' || g from generate_series(1, n) g;
  return sid;
end $$;

-- dedupe: two spellings of one address give one recipient row.
do $$
declare before_total int; after_total int; r jsonb;
begin
  r := public.admin_blast_create_internal(null, 'plain', null, 'S', 'M', 'hub', null);
  before_total := (r->>'total')::int;
  insert into public.authorized_emails (email, name) values ('Dedupe.Check@Test.invalid', 'A'), ('  dedupe.check@test.invalid ', 'B');
  r := public.admin_blast_create_internal(null, 'plain', null, 'S', 'M', 'hub', null);
  after_total := (r->>'total')::int;
  if after_total <> before_total + 1 then raise exception 'dedupe: % -> %', before_total, after_total; end if;
  delete from public.email_sends;
end $$;

-- day1_cap: 107 recipients, first claim 55, an immediate second claim 0.
do $$
declare sid uuid; n1 int; n2 int;
begin
  sid := pg_temp.mk_send(107);
  select count(*) into n1 from public.blast_claim_internal(sid, false, false);
  select count(*) into n2 from public.blast_claim_internal(sid, false, false);
  if n1 <> 55 or n2 <> 0 then raise exception 'day1_cap: % then %', n1, n2; end if;
  delete from public.email_sends;
end $$;

-- two_blasts: 40 already sent today on send A leaves 15 for send B.
do $$
declare a uuid; b uuid; n int;
begin
  a := pg_temp.mk_send(40);
  update public.email_send_recipients set sent_at = now() where send_id = a;
  b := pg_temp.mk_send(50);
  select count(*) into n from public.blast_claim_internal(b, false, false);
  if n <> 15 then raise exception 'two_blasts: %', n; end if;
  delete from public.email_sends;
end $$;

-- scheduled_same_day: a send with a row sent today is skipped by the cron.
do $$
declare sid uuid; n int;
begin
  sid := pg_temp.mk_send(10);
  update public.email_send_recipients set sent_at = now() where send_id = sid and email = 'r0001@test.invalid';
  select count(*) into n from public.blast_claim_internal(sid, true, false);
  if n <> 0 then raise exception 'scheduled_same_day: %', n; end if;
  delete from public.email_sends;
end $$;

-- scheduled_next_day: rows sent yesterday; the cron takes least(55, unsent).
do $$
declare sid uuid; n int;
begin
  sid := pg_temp.mk_send(107);
  update public.email_send_recipients set sent_at = now() - interval '1 day'
   where send_id = sid and email <= 'r0055@test.invalid';
  select count(*) into n from public.blast_claim_internal(sid, true, false);
  if n <> 52 then raise exception 'scheduled_next_day: %', n; end if;
  delete from public.email_sends;
end $$;

-- lock: two claims inside 10 minutes never share a row.
do $$
declare sid uuid; shared int;
begin
  sid := pg_temp.mk_send(30);
  create temp table c1 on commit drop as select email from public.blast_claim_internal(sid, false, false);
  create temp table c2 on commit drop as select email from public.blast_claim_internal(sid, false, false);
  select count(*) into shared from c1 join c2 using (email);
  if shared <> 0 or (select count(*) from c1) <> 30 then raise exception 'lock: shared %', shared; end if;
  drop table c1; drop table c2;
  delete from public.email_sends;
end $$;

-- retry: rows marked with an error stay unsent, and come back on the next claim.
do $$
declare sid uuid; n int; bad int;
begin
  sid := pg_temp.mk_send(3);
  perform public.blast_claim_internal(sid, false, false);
  perform public.blast_mark_internal(sid, array['r0001@test.invalid','r0002@test.invalid','r0003@test.invalid'], 'Resend returned 500');
  select count(*) into bad from public.email_send_recipients where send_id = sid and sent_at is null and error = 'Resend returned 500';
  if bad <> 3 then raise exception 'retry: marked %', bad; end if;
  select count(*) into n from public.blast_claim_internal(sid, false, false);
  if n <> 3 then raise exception 'retry: reclaimed %', n; end if;
  perform public.blast_mark_internal(sid, array['r0001@test.invalid','r0002@test.invalid','r0003@test.invalid'], null);
  select count(*) into n from public.email_send_recipients where send_id = sid and sent_at is not null and error is null;
  if n <> 3 then raise exception 'retry: sent %', n; end if;
  delete from public.email_sends;
end $$;

-- utc_day: the cap follows the UTC date (Resend's day). 40 sent at the start of
-- today's UTC day (evening of the previous ET date) leave 15.
do $$
declare a uuid; b uuid; n int;
begin
  a := pg_temp.mk_send(40);
  update public.email_send_recipients set sent_at = (date_trunc('day', now() at time zone 'UTC') at time zone 'UTC') + interval '1 second' where send_id = a;
  b := pg_temp.mk_send(50);
  select count(*) into n from public.blast_claim_internal(b, false, false);
  if n <> 15 then raise exception 'utc_day: %', n; end if;
  delete from public.email_sends;
end $$;

-- scheduled_skips_failed: the cron never resends failed rows; they wait for Retry.
do $$
declare sid uuid; n int;
begin
  sid := pg_temp.mk_send(5);
  update public.email_send_recipients set error = 'bad address' where send_id = sid and email in ('r0001@test.invalid', 'r0002@test.invalid');
  select count(*) into n from public.blast_claim_internal(sid, true, false);
  if n <> 3 then raise exception 'scheduled_skips_failed: %', n; end if;
  delete from public.email_sends;
end $$;

-- retry_only_failed: Retry takes only failed rows, never queued ones.
do $$
declare sid uuid; n int;
begin
  sid := pg_temp.mk_send(5);
  update public.email_send_recipients set error = 'bad address' where send_id = sid and email in ('r0004@test.invalid', 'r0005@test.invalid');
  select count(*) into n from public.blast_claim_internal(sid, false, true);
  if n <> 2 then raise exception 'retry_only_failed: %', n; end if;
  delete from public.email_sends;
end $$;

-- cancel: a stopped send is never claimed and is not due.
do $$
declare sid uuid; n int;
begin
  sid := pg_temp.mk_send(5);
  perform public.admin_blast_cancel_internal(sid);
  select count(*) into n from public.blast_claim_internal(sid, false, false);
  if n <> 0 then raise exception 'cancel: claimed %', n; end if;
  if exists (select 1 from public.blast_due_internal() d where d = sid) then raise exception 'cancel: still due'; end if;
  delete from public.email_sends;
end $$;

select 'all blast checks passed' as result;

rollback;
