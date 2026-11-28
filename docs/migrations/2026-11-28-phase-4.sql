-- Phase 4: Ask the Pad search index, gig board, pricing survey, wins wall (additive).
-- New tables: RLS on, no policies, grants revoked. Members and the server reach
-- them only through security-definer functions.

-- ── Ask the Pad: transcript search index ───────────────────────────────────
create table if not exists public.transcript_chunks (
  id bigserial primary key,
  recording_id uuid not null references public.recordings(id) on delete cascade,
  start_s int,
  body text not null,
  tsv tsvector generated always as (to_tsvector('english', body)) stored
);
create index if not exists transcript_chunks_tsv on public.transcript_chunks using gin (tsv);
create index if not exists transcript_chunks_rec on public.transcript_chunks (recording_id);

-- Split a stored transcript ("[m:ss] words" lines) into ~90-second chunks.
create or replace function public.rebuild_transcript_chunks(p_recording uuid) returns int
language plpgsql security definer set search_path = public as $$
declare tbody text; line text; m text[]; secs int; cur_start int; cur text := ''; n int := 0; words text[]; i int;
begin
  delete from public.transcript_chunks where recording_id = p_recording;
  select t.body into tbody from public.recording_transcripts t where t.recording_id = p_recording;
  if tbody is null then return 0; end if;
  foreach line in array string_to_array(tbody, E'\n') loop
    m := regexp_match(line, '^\[(?:(\d+):)?(\d+):(\d{2})\]\s*(.*)$');
    if m is null then continue; end if;
    secs := coalesce(m[1]::int, 0) * 3600 + m[2]::int * 60 + m[3]::int;
    if cur_start is null then cur_start := secs; end if;
    if secs - cur_start >= 90 and cur <> '' then
      insert into public.transcript_chunks(recording_id, start_s, body) values (p_recording, cur_start, trim(cur));
      n := n + 1; cur_start := secs; cur := '';
    end if;
    cur := cur || ' ' || m[4];
  end loop;
  if cur <> '' then insert into public.transcript_chunks(recording_id, start_s, body) values (p_recording, cur_start, trim(cur)); n := n + 1; end if;
  if n = 0 then -- pasted text without timestamps: 250-word chunks
    words := regexp_split_to_array(trim(tbody), '\s+');
    i := 1;
    while i <= coalesce(array_length(words, 1), 0) loop
      insert into public.transcript_chunks(recording_id, start_s, body) values (p_recording, null, array_to_string(words[i:i + 249], ' '));
      n := n + 1; i := i + 250;
    end loop;
  end if;
  return n;
end $$;

create or replace function public.trg_transcript_chunks() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public.rebuild_transcript_chunks(new.recording_id); return new; end $$;
drop trigger if exists transcript_chunks_sync on public.recording_transcripts;
create trigger transcript_chunks_sync after insert or update on public.recording_transcripts
  for each row execute function public.trg_transcript_chunks();

-- Server-only search (cron/server key). AND first, OR when too few hits.
create or replace function public.transcript_search(k text, p_query text, p_limit int default 10) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q tsquery; out jsonb; lim int := least(greatest(coalesce(p_limit, 10), 1), 15);
begin
  if not public.named_key_ok('cron', k) then raise exception 'bad-key'; end if;
  q := websearch_to_tsquery('english', coalesce(p_query, ''));
  if (select count(*) from public.transcript_chunks c where c.tsv @@ q) < 4 then
    q := nullif(replace(plainto_tsquery('english', coalesce(p_query, ''))::text, '&', '|'), '')::tsquery;
  end if;
  if q is null then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into out from (
    select c.recording_id, r.title, r.date, r.host, c.start_s, left(c.body, 2000) as text
      from public.transcript_chunks c join public.recordings r on r.id = c.recording_id
     where c.tsv @@ q order by ts_rank(c.tsv, q) desc limit lim) x;
  return out;
end $$;

create table if not exists public.ask_log (
  id bigserial primary key,
  email text not null,
  question text not null,
  answer text,
  sources jsonb,
  created_at timestamptz not null default now()
);
create or replace function public.ask_used_today(k text, p_email text) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not public.named_key_ok('cron', k) then raise exception 'bad-key'; end if;
  return (select count(*) from public.ask_log where lower(email) = lower(p_email) and created_at > now() - interval '24 hours');
end $$;
create or replace function public.ask_record(k text, p_email text, p_question text, p_answer text, p_sources jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.named_key_ok('cron', k) then raise exception 'bad-key'; end if;
  insert into public.ask_log(email, question, answer, sources) values (lower(p_email), left(p_question, 1000), p_answer, p_sources);
end $$;
create or replace function public.admin_ask_log(k text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return coalesce((select jsonb_agg(x) from (select l.id, l.question, l.created_at, a.name from public.ask_log l
    left join public.authorized_emails a on lower(a.email) = l.email order by l.created_at desc limit 200) x), '[]'::jsonb);
end $$;

-- ── Gig and referral board ─────────────────────────────────────────────────
create table if not exists public.gigs (
  id uuid primary key default gen_random_uuid(),
  owner_email text not null,
  kind text not null check (kind in ('need', 'offer', 'referral')),
  title text not null check (char_length(title) between 3 and 120),
  details text check (char_length(details) <= 2000),
  location text check (char_length(location) <= 120),
  budget text check (char_length(budget) <= 80),
  when_text text check (char_length(when_text) <= 80),
  status text not null default 'open' check (status in ('open', 'filled', 'hidden')),
  created_at timestamptz not null default now()
);
create table if not exists public.gig_interest (
  gig_id uuid not null references public.gigs(id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  primary key (gig_id, email)
);

create or replace function public.gigs_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare em text := public.my_email();
begin
  if not public.is_member() then return null; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select g.id, g.kind, g.title, g.details, g.location, g.budget, g.when_text, g.status, g.created_at,
           a.name as poster,
           (select m.photo_url from public.members m where m.approved and lower(m.owner_email) = lower(g.owner_email) and coalesce(m.photo_url, '') <> '' limit 1) as photo,
           lower(g.owner_email) = em as mine,
           (select count(*) from public.gig_interest i where i.gig_id = g.id) as interested,
           exists (select 1 from public.gig_interest i where i.gig_id = g.id and i.email = em) as me_interested
      from public.gigs g left join public.authorized_emails a on lower(a.email) = lower(g.owner_email)
     where g.status <> 'hidden' and (g.status = 'open' or g.created_at > now() - interval '30 days')) x), '[]'::jsonb);
end $$;

create or replace function public.gig_add(p_kind text, p_title text, p_details text, p_location text, p_budget text, p_when text) returns uuid
language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if not public.is_member() then raise exception 'not-member'; end if;
  if (select count(*) from public.gigs where lower(owner_email) = public.my_email() and created_at > now() - interval '24 hours') >= 5 then raise exception 'too-many'; end if;
  insert into public.gigs(owner_email, kind, title, details, location, budget, when_text)
  values (public.my_email(), p_kind, trim(p_title), nullif(trim(p_details), ''), nullif(trim(p_location), ''), nullif(trim(p_budget), ''), nullif(trim(p_when), ''))
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.gig_set_status(p_gig uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'not-member'; end if;
  if p_status not in ('open', 'filled') then raise exception 'bad-status'; end if;
  update public.gigs set status = p_status where id = p_gig and lower(owner_email) = public.my_email();
end $$;

create or replace function public.gig_remove(p_gig uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'not-member'; end if;
  delete from public.gigs where id = p_gig and lower(owner_email) = public.my_email();
end $$;

-- Server-only: record interest and hand back the poster's address for the
-- relay email. The asker's email was verified from their session by the server.
create or replace function public.gig_contact(k text, p_gig uuid, p_from text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g public.gigs; from_name text; to_name text;
begin
  if not public.named_key_ok('cron', k) then raise exception 'bad-key'; end if;
  select name into from_name from public.authorized_emails where lower(email) = lower(p_from);
  if not found then raise exception 'not-member'; end if;
  select * into g from public.gigs where id = p_gig and status = 'open';
  if g.id is null then raise exception 'not-open'; end if;
  if lower(g.owner_email) = lower(p_from) then raise exception 'own-gig'; end if;
  if exists (select 1 from public.gig_interest where gig_id = p_gig and email = lower(p_from)) then raise exception 'already'; end if;
  insert into public.gig_interest(gig_id, email) values (p_gig, lower(p_from));
  select name into to_name from public.authorized_emails where lower(email) = lower(g.owner_email);
  return jsonb_build_object('to', g.owner_email, 'to_name', to_name, 'from_name', from_name, 'title', g.title, 'kind', g.kind);
end $$;

create or replace function public.admin_gigs(k text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select g.*, a.name as poster, (select count(*) from public.gig_interest i where i.gig_id = g.id) as interested
      from public.gigs g left join public.authorized_emails a on lower(a.email) = lower(g.owner_email)) x), '[]'::jsonb);
end $$;
create or replace function public.admin_gig_status(k text, p_gig uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  update public.gigs set status = p_status where id = p_gig;
end $$;

-- ── Anonymous pricing survey ───────────────────────────────────────────────
create table if not exists public.price_reports (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  service text not null check (char_length(service) between 2 and 60),
  unit text not null check (unit in ('project', 'day', 'month')),
  amount numeric not null check (amount > 0 and amount < 1000000),
  region text check (char_length(region) <= 60),
  created_at timestamptz not null default now(),
  unique (email, service, unit)
);

create or replace function public.price_submit(p_service text, p_unit text, p_amount numeric, p_region text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'not-member'; end if;
  insert into public.price_reports(email, service, unit, amount, region)
  values (public.my_email(), trim(p_service), p_unit, round(p_amount), nullif(trim(p_region), ''))
  on conflict (email, service, unit) do update set amount = excluded.amount, region = excluded.region, created_at = now();
end $$;

create or replace function public.price_remove(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'not-member'; end if;
  delete from public.price_reports where id = p_id and email = public.my_email();
end $$;

-- Ranges only where 3+ members reported, so no single answer can be singled out.
create or replace function public.price_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare em text := public.my_email();
begin
  if not public.is_member() then return null; end if;
  return jsonb_build_object(
    'total', (select count(distinct email) from public.price_reports),
    'rows', coalesce((select jsonb_agg(x order by x.n desc, x.service) from (
      select service, unit, count(*) as n,
             case when count(*) >= 3 then percentile_disc(0.25) within group (order by amount) end as p25,
             case when count(*) >= 3 then percentile_disc(0.5) within group (order by amount) end as p50,
             case when count(*) >= 3 then percentile_disc(0.75) within group (order by amount) end as p75
        from public.price_reports group by service, unit) x), '[]'::jsonb),
    'mine', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'service', service, 'unit', unit, 'amount', amount, 'region', region) order by service)
                        from public.price_reports where email = em), '[]'::jsonb));
end $$;

-- ── Wins wall ──────────────────────────────────────────────────────────────
create table if not exists public.wins (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  body text not null check (char_length(body) between 3 and 600),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.win_cheers (
  win_id uuid not null references public.wins(id) on delete cascade,
  email text not null,
  primary key (win_id, email)
);

create or replace function public.wins_list(p_limit int default 20) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare em text := public.my_email();
begin
  if not public.is_member() then return null; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select w.id, w.body, w.created_at, a.name,
           (select m.photo_url from public.members m where m.approved and lower(m.owner_email) = w.email and coalesce(m.photo_url, '') <> '' limit 1) as photo,
           (select count(*) from public.win_cheers c where c.win_id = w.id) as cheers,
           exists (select 1 from public.win_cheers c where c.win_id = w.id and c.email = em) as cheered,
           w.email = em as mine
      from public.wins w left join public.authorized_emails a on lower(a.email) = w.email
     where not w.hidden order by w.created_at desc limit least(greatest(coalesce(p_limit, 20), 1), 50)) x), '[]'::jsonb);
end $$;

create or replace function public.win_add(p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if not public.is_member() then raise exception 'not-member'; end if;
  if (select count(*) from public.wins where email = public.my_email() and created_at > now() - interval '24 hours') >= 3 then raise exception 'too-many'; end if;
  insert into public.wins(email, body) values (public.my_email(), trim(p_body)) returning id into new_id;
  return new_id;
end $$;

create or replace function public.win_cheer(p_win uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare em text := public.my_email();
begin
  if not public.is_member() then raise exception 'not-member'; end if;
  if exists (select 1 from public.win_cheers where win_id = p_win and email = em) then
    delete from public.win_cheers where win_id = p_win and email = em; return false;
  end if;
  insert into public.win_cheers(win_id, email) values (p_win, em); return true;
end $$;

create or replace function public.win_remove(p_win uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'not-member'; end if;
  delete from public.wins where id = p_win and email = public.my_email();
end $$;

create or replace function public.admin_wins(k text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select w.id, w.body, w.hidden, w.created_at, a.name, (select count(*) from public.win_cheers c where c.win_id = w.id) as cheers
      from public.wins w left join public.authorized_emails a on lower(a.email) = w.email) x), '[]'::jsonb);
end $$;
create or replace function public.admin_win_hide(k text, p_win uuid, p_hidden boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  update public.wins set hidden = p_hidden where id = p_win;
end $$;

-- ── Lock down ──────────────────────────────────────────────────────────────
alter table public.transcript_chunks enable row level security;
alter table public.ask_log enable row level security;
alter table public.gigs enable row level security;
alter table public.gig_interest enable row level security;
alter table public.price_reports enable row level security;
alter table public.wins enable row level security;
alter table public.win_cheers enable row level security;
revoke all on public.transcript_chunks, public.ask_log, public.gigs, public.gig_interest, public.price_reports, public.wins, public.win_cheers from anon, authenticated;
revoke all on sequence public.transcript_chunks_id_seq, public.ask_log_id_seq from anon, authenticated;

revoke all on function public.rebuild_transcript_chunks(uuid) from public, anon, authenticated;
revoke all on function public.trg_transcript_chunks() from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'gigs_list()', 'gig_add(text, text, text, text, text, text)', 'gig_set_status(uuid, text)', 'gig_remove(uuid)',
    'price_submit(text, text, numeric, text)', 'price_remove(uuid)', 'price_summary()',
    'wins_list(int)', 'win_add(text)', 'win_cheer(uuid)', 'win_remove(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array[
    'transcript_search(text, text, int)', 'ask_used_today(text, text)', 'ask_record(text, text, text, text, jsonb)', 'admin_ask_log(text)',
    'gig_contact(text, uuid, text)', 'admin_gigs(text)', 'admin_gig_status(text, uuid, text)', 'admin_wins(text)', 'admin_win_hide(text, uuid, boolean)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

-- Index the transcripts already stored.
select public.rebuild_transcript_chunks(recording_id) from public.recording_transcripts;
