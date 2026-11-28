-- Phase 2 "Get members in", step A (additive, safe while the old code is live).
-- Step B (…-get-members-in-B.sql) runs after the new code is live.
-- 1) Invite tracking on the login list.
-- 2) A private owner_email on Directory profiles and map pins, so the hub knows
--    which ones are yours. Members can't read it (column privileges); only the
--    security-definer functions below use it.
-- 3) my_setup(): the signed-in member's checklist state.
-- 4) admin_member_activity(k): the admin's per-member view (signed in, last seen,
--    profile, pin, invites). admin_mark_invited(k, emails): records invites sent.

alter table public.authorized_emails add column if not exists last_invited_at timestamptz;
alter table public.authorized_emails add column if not exists invite_count int not null default 0;
alter table public.members  add column if not exists owner_email text;
alter table public.map_pins add column if not exists owner_email text;

create or replace function public.my_setup() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare em text := lower(coalesce(auth.jwt() ->> 'email', '')); nm text; papproved boolean; has_prof boolean := false; pin_ok boolean;
begin
  if em = '' or not public.is_member() then return null; end if;
  select name into nm from public.authorized_emails where lower(email) = em;
  select approved into papproved from public.members
   where lower(owner_email) = em or (owner_email is null and nm is not null and lower(trim(name)) = lower(trim(nm)))
   order by approved desc limit 1;
  has_prof := found;
  select exists (select 1 from public.map_pins
                  where lower(owner_email) = em or (owner_email is null and nm is not null and lower(trim(name)) = lower(trim(nm)))) into pin_ok;
  return jsonb_build_object('name', nm, 'has_profile', has_prof, 'profile_approved', coalesce(papproved, false), 'has_pin', pin_ok);
end $$;

create or replace function public.admin_member_activity(k text) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare out jsonb;
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'email', a.email, 'name', a.name, 'added', a.created_at,
      'last_sign_in', u.last_sign_in_at,
      'last_seen', (select max(coalesce(s.refreshed_at, s.updated_at, s.created_at)) from auth.sessions s where s.user_id = u.id),
      'invite_count', a.invite_count, 'last_invited', a.last_invited_at,
      'profile', (select case when bool_or(m.approved) then 'live' when count(*) > 0 then 'pending' else null end
                    from public.members m where lower(m.owner_email) = lower(a.email)
                       or (m.owner_email is null and lower(trim(m.name)) = lower(trim(a.name)))),
      'pin', (select case when bool_or(p.approved) then 'live' when count(*) > 0 then 'pending' else null end
                from public.map_pins p where lower(p.owner_email) = lower(a.email)
                   or (p.owner_email is null and lower(trim(p.name)) = lower(trim(a.name))))
    ) order by a.created_at desc), '[]'::jsonb) into out
  from public.authorized_emails a
  left join auth.users u on lower(u.email) = lower(a.email);
  return out;
end $$;

create or replace function public.admin_mark_invited(k text, emails text[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  update public.authorized_emails set last_invited_at = now(), invite_count = invite_count + 1
   where lower(email) = any (select lower(x) from unnest(emails) x);
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.my_setup() from public;
revoke all on function public.admin_member_activity(text) from public;
revoke all on function public.admin_mark_invited(text, text[]) from public;
grant execute on function public.my_setup() to authenticated;
grant execute on function public.admin_member_activity(text) to anon, authenticated;
grant execute on function public.admin_mark_invited(text, text[]) to anon, authenticated;
