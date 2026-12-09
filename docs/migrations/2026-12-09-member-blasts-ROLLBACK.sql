-- Rollback for 2026-12-09-member-blasts.sql. Deletes all blast history.
drop function if exists public.admin_blast_status(text);
drop function if exists public.blast_due(text);
drop function if exists public.blast_get(text, uuid);
drop function if exists public.blast_mark(text, uuid, text[], text);
drop function if exists public.blast_mark_internal(uuid, text[], text);
drop function if exists public.blast_claim(text, uuid, boolean);
drop function if exists public.blast_claim_internal(uuid, boolean);
drop function if exists public.admin_blast_create(text, text, text, text, text, text, text, jsonb);
drop function if exists public.admin_blast_create_internal(text, text, text, text, text, text, jsonb);
drop function if exists public.blast_key_ok(text);
-- From 2026-12-09-member-blasts-fix.sql:
drop function if exists public.admin_blast_cancel(text, uuid);
drop function if exists public.admin_blast_cancel_internal(uuid);
drop function if exists public.blast_due_internal();
drop function if exists public.blast_claim(text, uuid, boolean, boolean);
drop function if exists public.blast_claim_internal(uuid, boolean, boolean);
drop table if exists public.email_send_recipients;
drop table if exists public.email_sends;
