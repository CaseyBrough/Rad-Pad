-- Lock the door, step 1 of 2 (additive, safe to run while the old code is live).
-- Admin reads/writes go through these passphrase-checked functions instead of
-- open table policies. Step 2 (…-2-policies.sql) removes the open policies.

-- Is the signed-in user on the login list? Used by the row policies in step 2.
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'email', '') <> ''
     and exists (select 1 from public.authorized_emails a
                  where lower(a.email) = lower(auth.jwt() ->> 'email'));
$$;

-- The login page asks this before it sends a sign-in link (no list read needed).
create or replace function public.email_is_authorized(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.authorized_emails
                  where lower(email) = lower(trim(coalesce(p_email, ''))));
$$;

create or replace function public.admin_table_ok(p_table text) returns boolean
language sql immutable set search_path = public as $$
  select p_table in ('recordings','resources','events','links','members','map_pins',
                     'announcements','authorized_emails','site_settings');
$$;

-- Whole table as JSON, for the admin panel (tables are small: largest ~110 rows).
create or replace function public.admin_rows(k text, p_table text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare out jsonb;
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  if not public.admin_table_ok(p_table) then raise exception 'bad-table'; end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I t', p_table) into out;
  return out;
end $$;

-- insert | update | delete | upsert for the admin panel. Only columns present in
-- the payload are written, so table defaults (id, created_at, approved) still apply.
create or replace function public.admin_write(k text, p_table text, p_op text, p_id text default null, p_data jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  rws jsonb; first jsonb; cols text; sets text; conflict text := ''; out jsonb;
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  if not public.admin_table_ok(p_table) then raise exception 'bad-table'; end if;

  if p_op = 'delete' then
    if p_table = 'site_settings' then
      execute 'delete from public.site_settings where key = $1' using p_id;
    else
      execute format('delete from public.%I where id = $1::uuid', p_table) using p_id;
    end if;
    return jsonb_build_object('ok', true);
  end if;

  rws := case when jsonb_typeof(p_data) = 'array' then p_data else jsonb_build_array(p_data) end;
  if rws is null or jsonb_array_length(rws) = 0 then return '[]'::jsonb; end if;
  first := rws -> 0;

  if p_op in ('insert', 'upsert') then
    select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) into cols
      from information_schema.columns c
     where c.table_schema = 'public' and c.table_name = p_table and first ? c.column_name;
    if cols is null then raise exception 'no-columns'; end if;
    if p_op = 'upsert' then
      if p_table = 'authorized_emails' then conflict := ' on conflict (email) do update set name = excluded.name';
      elsif p_table = 'site_settings' then conflict := ' on conflict (key) do update set value = excluded.value';
      else raise exception 'bad-op'; end if;
    end if;
    execute format('with w as (insert into public.%1$I (%2$s) select %2$s from jsonb_populate_recordset(null::public.%1$I, $1)%3$s returning *) select coalesce(jsonb_agg(to_jsonb(w)), ''[]''::jsonb) from w',
                   p_table, cols, conflict) into out using rws;
    return out;
  elsif p_op = 'update' then
    select string_agg(format('%1$I = r.%1$I', c.column_name), ', ' order by c.ordinal_position) into sets
      from information_schema.columns c
     where c.table_schema = 'public' and c.table_name = p_table and first ? c.column_name
       and c.column_name not in ('id', 'created_at');
    if sets is null then raise exception 'no-columns'; end if;
    execute format('with w as (update public.%1$I t set %2$s from jsonb_populate_record(null::public.%1$I, $1) r where t.id = $2::uuid returning t.*) select coalesce(jsonb_agg(to_jsonb(w)), ''[]''::jsonb) from w',
                   p_table, sets) into out using first, p_id;
    return out;
  end if;
  raise exception 'bad-op';
end $$;

-- The subscribable calendar feed: events only for the right token.
create or replace function public.events_feed(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tok text; out jsonb;
begin
  select value into tok from public.site_settings where key = 'feed_token';
  if tok is null or tok = '' or p_token is distinct from tok then return null; end if;
  select coalesce(jsonb_agg(to_jsonb(e) order by e.event_date), '[]'::jsonb) into out from public.events e;
  return out;
end $$;

revoke all on function public.is_member() from public;
revoke all on function public.email_is_authorized(text) from public;
revoke all on function public.admin_table_ok(text) from public;
revoke all on function public.admin_rows(text, text) from public;
revoke all on function public.admin_write(text, text, text, text, jsonb) from public;
revoke all on function public.events_feed(text) from public;
grant execute on function public.is_member() to anon, authenticated;
grant execute on function public.email_is_authorized(text) to anon, authenticated;
grant execute on function public.admin_table_ok(text) to anon, authenticated;
grant execute on function public.admin_rows(text, text) to anon, authenticated;
grant execute on function public.admin_write(text, text, text, text, jsonb) to anon, authenticated;
grant execute on function public.events_feed(text) to anon, authenticated;

-- The admin unlock screen asks admin_key_ok directly (a wrong guess still waits 1s).
grant execute on function public.admin_key_ok(text) to anon, authenticated;
