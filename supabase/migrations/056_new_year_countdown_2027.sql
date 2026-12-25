begin;

-- Countdown configuration lives in the existing platform_config table.
-- Clients never receive direct table access; the public RPC returns only the
-- active countdown payload and all writes are checked with public.is_admin().
create or replace function public.admin_get_new_year_countdown()
returns jsonb language plpgsql stable security definer
set search_path=public,auth,pg_temp set row_security=off as $$
declare settings jsonb;
begin
 if auth.uid() is null or not public.is_admin() then
  raise exception 'Administrator access required' using errcode='42501';
 end if;
 select value::jsonb into settings from public.platform_config where key='new_year_countdown';
 return coalesce(settings,jsonb_build_object(
  'enabled',false,'target_at','2027-01-01T08:00:00Z','title','New Year 2027',
  'subtitle','A new year. A new chapter.','theme','midnight','animations_enabled',true,'show_seconds',true));
end $$;

create or replace function public.get_new_year_countdown()
returns jsonb language plpgsql stable security definer
set search_path=public,auth,pg_temp set row_security=off as $$
declare settings jsonb;
begin
 if auth.uid() is null or not public.is_active_user() then
  raise exception 'Active account required' using errcode='42501';
 end if;
 select value::jsonb into settings from public.platform_config where key='new_year_countdown';
 if coalesce((settings->>'enabled')::boolean,false) is not true then return null; end if;
 return settings;
end $$;

create or replace function public.admin_update_new_year_countdown(
 p_enabled boolean,
 p_target_at timestamptz,
 p_title text,
 p_subtitle text,
 p_theme text,
 p_animations_enabled boolean,
 p_show_seconds boolean
) returns jsonb language plpgsql security definer
set search_path=public,auth,pg_temp set row_security=off as $$
declare settings jsonb;
begin
 if auth.uid() is null or not public.is_admin() then
  raise exception 'Administrator access required' using errcode='42501';
 end if;
 if p_target_at is null then raise exception 'Choose a target date and time'; end if;
 if char_length(trim(coalesce(p_title,''))) not between 1 and 100 then raise exception 'Event title must be between 1 and 100 characters'; end if;
 if char_length(coalesce(p_subtitle,''))>200 then raise exception 'Subtitle must be 200 characters or fewer'; end if;
 if p_theme is null or p_theme not in ('midnight','electric','aurora','gold') then raise exception 'Unsupported countdown theme'; end if;
 settings:=jsonb_build_object(
  'enabled',coalesce(p_enabled,false),
  'target_at',p_target_at,
  'title',trim(p_title),
  'subtitle',trim(coalesce(p_subtitle,'')),
  'theme',p_theme,
  'animations_enabled',coalesce(p_animations_enabled,false),
  'show_seconds',coalesce(p_show_seconds,true),
  'updated_at',now()
 );
 insert into public.platform_config(key,value,updated_at)
 values('new_year_countdown',settings::text,now())
 on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at;
 return settings;
end $$;

create or replace function public.broadcast_new_year_countdown_update()
returns trigger language plpgsql security definer
set search_path=public,pg_temp as $$
begin
 if new.key='new_year_countdown' then
  perform realtime.send(jsonb_build_object('changed_at',now()),'countdown_updated','new-year-countdown',false);
 end if;
 return new;
end $$;
revoke all on function public.broadcast_new_year_countdown_update() from public,anon,authenticated;
drop trigger if exists platform_config_new_year_countdown_broadcast on public.platform_config;
create trigger platform_config_new_year_countdown_broadcast
after insert or update of value on public.platform_config
for each row execute function public.broadcast_new_year_countdown_update();

revoke all on function public.admin_get_new_year_countdown() from public,anon;
grant execute on function public.admin_get_new_year_countdown() to authenticated;
revoke all on function public.get_new_year_countdown() from public,anon;
grant execute on function public.get_new_year_countdown() to authenticated;
revoke all on function public.admin_update_new_year_countdown(boolean,timestamptz,text,text,text,boolean,boolean) from public,anon;
grant execute on function public.admin_update_new_year_countdown(boolean,timestamptz,text,text,text,boolean,boolean) to authenticated;

commit;