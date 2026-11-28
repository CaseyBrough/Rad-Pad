-- Setup checklist asked members who were already on the Directory / map to add
-- themselves again. Cause: profiles and pins link to a login by EXACT name, and
-- names differ in small ways ("Casey O'Farrell " vs "Casey OFarrell",
-- "Tyler Furlan (TFF Productions)", double spaces, " - Company" suffixes).
-- Fix: 1) a forgiving name match, 2) link the known mismatches by email.

create or replace function public.norm_name(t text) returns text
language sql immutable set search_path = public as $$
  select trim(regexp_replace(
           regexp_replace(
             lower(split_part(regexp_replace(coalesce(t, ''), '\([^)]*\)', '', 'g'), ' - ', 1)),
           '[^a-z0-9 ]', '', 'g'),
         '\s+', ' ', 'g'))
$$;

create or replace function public.my_setup() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare em text := lower(coalesce(auth.jwt() ->> 'email', '')); nm text; papproved boolean; has_prof boolean := false; pin_ok boolean;
begin
  if em = '' or not public.is_member() then return null; end if;
  select name into nm from public.authorized_emails where lower(email) = em;
  select approved into papproved from public.members
   where lower(owner_email) = em or (owner_email is null and nm is not null and public.norm_name(name) = public.norm_name(nm))
   order by approved desc limit 1;
  has_prof := found;
  select exists (select 1 from public.map_pins
                  where lower(owner_email) = em or (owner_email is null and nm is not null and public.norm_name(name) = public.norm_name(nm))) into pin_ok;
  return jsonb_build_object('name', nm, 'has_profile', has_prof, 'profile_approved', coalesce(papproved, false), 'has_pin', pin_ok);
end $$;

create or replace function public.admin_member_activity(k text) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare out jsonb;
begin
  if not public.admin_key_ok(k) then raise exception 'bad-key'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'email', a.email, 'name', a.name, 'added', a.created_at,
      'referred_by', a.referred_by, 'admin_notes', a.admin_notes,
      'last_sign_in', u.last_sign_in_at,
      'last_seen', (select max(coalesce(s.refreshed_at, s.updated_at, s.created_at)) from auth.sessions s where s.user_id = u.id),
      'invite_count', a.invite_count, 'last_invited', a.last_invited_at,
      'specialty', (select m.specialty from public.members m where lower(m.owner_email) = lower(a.email)
                       or (m.owner_email is null and public.norm_name(m.name) = public.norm_name(a.name)) order by m.approved desc limit 1),
      'profile', (select case when bool_or(m.approved) then 'live' when count(*) > 0 then 'pending' else null end
                    from public.members m where lower(m.owner_email) = lower(a.email)
                       or (m.owner_email is null and public.norm_name(m.name) = public.norm_name(a.name))),
      'pin', (select case when bool_or(p.approved) then 'live' when count(*) > 0 then 'pending' else null end
                from public.map_pins p where lower(p.owner_email) = lower(a.email)
                   or (p.owner_email is null and public.norm_name(p.name) = public.norm_name(a.name))),
      'views_30d', (select count(*) from public.page_views v where v.email = lower(a.email) and v.at > now() - interval '30 days'),
      'calls_watched', (select count(distinct v.recording_id) from public.page_views v where v.email = lower(a.email) and v.recording_id is not null)
    ) order by a.created_at desc), '[]'::jsonb) into out
  from public.authorized_emails a
  left join auth.users u on lower(u.email) = lower(a.email);
  return out;
end $$;

-- Link the known mismatches (names differ too much for any safe rule).
update public.members  set owner_email = 'casey@bodastudios.com', name = trim(name) where id = '5bbd3515-1dbd-4d40-aa17-493212c49eb0' and owner_email is null;
update public.map_pins set owner_email = 'casey@bodastudios.com' where id = 'd305e132-1ddd-4d4b-8089-9007ee9712e9' and owner_email is null;
update public.members  set owner_email = 'bryceroot@rootgroupmarketing.com' where id = 'cff39b43-1c02-468f-9ddf-bdc21704d969' and owner_email is null;
update public.map_pins set owner_email = 'bryceroot@rootgroupmarketing.com' where id = 'a23055c6-88e4-4c92-ae30-cc1988ada122' and owner_email is null;
update public.members  set owner_email = 'cassy.graceflix@gmail.com' where id = '0bfc20f8-b151-4153-99d5-65a3c26034a5' and owner_email is null;
update public.map_pins set owner_email = 'cassy.graceflix@gmail.com' where id = 'a1d8ba36-f283-4b72-9cbe-1e29111b87a1' and owner_email is null;
update public.map_pins set owner_email = 'lucidvisionsvideo@gmail.com' where id = 'baf7c815-53c4-4f90-9114-378ba08a9ff2' and owner_email is null;
update public.map_pins set owner_email = 'jsaucedofilm@gmail.com' where id = 'fb5fce33-a29f-4ceb-a897-f95b2271fe80' and owner_email is null;
update public.map_pins set owner_email = 'tylerfurlan@gmail.com' where id = '46544886-68cb-4dba-b14b-dd5b1b6e3ec5' and owner_email is null;
-- Left as is: Aaron Yabes (two login emails, same name, so the name match covers both);
-- Aileen Gonzalez (not on the login list).
