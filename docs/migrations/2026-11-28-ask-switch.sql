-- Ask the Pad on/off switch (applied as migration "ask_switch", 2026-11-28).
-- site_settings 'ask_enabled' = 'true' | 'false'; set from Admin → Community → Ask the Pad.
create or replace function public.feature_flags() returns jsonb
language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object('ask', coalesce((select value from public.site_settings where key = 'ask_enabled'), 'false') = 'true')
$function$;
revoke all on function public.feature_flags() from public;
grant execute on function public.feature_flags() to anon, authenticated;
insert into public.site_settings (key, value) values ('ask_enabled', 'false') on conflict (key) do update set value = 'false';
