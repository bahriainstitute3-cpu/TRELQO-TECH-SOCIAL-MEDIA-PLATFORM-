begin;

-- Additive foundations for account ownership, lifecycle, export requests and
-- privacy-preserving screen-time aggregation. Existing profile IDs and content
-- ownership remain unchanged in this migration.

create table if not exists public.profile_ownership (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  ownership_role text not null default 'owner' check (ownership_role in ('owner', 'manager')),
  created_at timestamptz not null default now(),
  unique (auth_user_id, profile_id)
);

insert into public.profile_ownership(profile_id, auth_user_id)
select p.id, p.id from public.profiles p
on conflict (profile_id) do nothing;

create index if not exists profile_ownership_auth_user_idx
  on public.profile_ownership(auth_user_id, created_at);

create table if not exists public.account_security_events (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles(id) on delete set null,
  actor_auth_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in (
    'deactivation_requested', 'account_reactivated', 'deletion_requested',
    'deletion_cancelled', 'export_requested', 'screen_time_reminder_changed',
    'admin_screen_time_viewed'
  )),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists account_security_events_profile_time_idx
  on public.account_security_events(profile_id, created_at desc);

create table if not exists public.account_deactivation_requests (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null default '' check (char_length(reason) <= 1000),
  status text not null default 'deactivated' check (status in ('deactivated', 'reactivated')),
  requested_at timestamptz not null default now(),
  reactivated_at timestamptz
);
create unique index if not exists account_deactivation_one_active_idx
  on public.account_deactivation_requests(profile_id) where status = 'deactivated';

create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null default '' check (char_length(reason) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'cancelled', 'processing', 'completed', 'failed')),
  requested_at timestamptz not null default now(),
  scheduled_for timestamptz not null default (now() + interval '30 days'),
  cancelled_at timestamptz,
  completed_at timestamptz
);
create unique index if not exists account_deletion_one_pending_idx
  on public.account_deletion_requests(profile_id) where status in ('pending', 'processing');

create table if not exists public.data_export_requests (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  format text not null check (format in ('json', 'csv', 'zip')),
  status text not null default 'pending' check (status in ('pending', 'processing', 'ready', 'expired', 'failed')),
  requested_at timestamptz not null default now(),
  completed_at timestamptz,
  expires_at timestamptz,
  storage_path text,
  failure_code text
);
create index if not exists data_export_requests_profile_time_idx
  on public.data_export_requests(profile_id, requested_at desc);

-- Do not store device fingerprints, IP addresses or access/refresh tokens here.
create table if not exists public.user_activity_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_seconds integer not null default 0 check (duration_seconds >= 0)
);
create index if not exists user_activity_sessions_user_time_idx
  on public.user_activity_sessions(user_id, started_at desc);

create table if not exists public.user_screen_time_daily (
  user_id uuid not null references public.profiles(id) on delete cascade,
  activity_date date not null default (now() at time zone 'utc')::date,
  total_seconds integer not null default 0 check (total_seconds >= 0),
  session_count integer not null default 0 check (session_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, activity_date)
);

create table if not exists public.user_screen_time_sections (
  user_id uuid not null references public.profiles(id) on delete cascade,
  activity_date date not null default (now() at time zone 'utc')::date,
  section text not null check (section in ('home', 'reels', 'explore', 'inbox', 'marketplace', 'services', 'communities', 'other')),
  total_seconds integer not null default 0 check (total_seconds >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, activity_date, section)
);

create table if not exists public.user_activity_presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  tab_id uuid not null,
  activity_session_id uuid not null references public.user_activity_sessions(id) on delete cascade,
  section text not null check (section in ('home', 'reels', 'explore', 'inbox', 'marketplace', 'services', 'communities', 'other')),
  heartbeat_at timestamptz not null default now()
);

alter table public.profiles drop constraint if exists profiles_account_status_check;
alter table public.profiles add constraint profiles_account_status_check
  check (account_status in ('active', 'suspended', 'deactivated', 'pending_deletion'));

do $$
declare table_name text;
begin
  foreach table_name in array array[
    'profile_ownership', 'account_security_events', 'account_deactivation_requests',
    'account_deletion_requests', 'data_export_requests', 'user_activity_sessions',
    'user_screen_time_daily', 'user_screen_time_sections', 'user_activity_presence'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon', table_name);
  end loop;
end $$;

grant select on public.profile_ownership to authenticated;
drop policy if exists profile_ownership_owner_read on public.profile_ownership;
create policy profile_ownership_owner_read on public.profile_ownership
  for select to authenticated using (auth_user_id = auth.uid());

grant select on public.account_deactivation_requests to authenticated;
create policy account_deactivation_owner_read on public.account_deactivation_requests
  for select to authenticated using (profile_id = auth.uid());

grant select on public.account_deletion_requests to authenticated;
create policy account_deletion_owner_read on public.account_deletion_requests
  for select to authenticated using (profile_id = auth.uid());

grant select on public.data_export_requests to authenticated;
create policy data_export_owner_read on public.data_export_requests
  for select to authenticated using (profile_id = auth.uid());

grant select on public.user_activity_sessions to authenticated;
create policy user_activity_sessions_owner_read on public.user_activity_sessions
  for select to authenticated using (user_id = auth.uid());
grant select on public.user_screen_time_daily to authenticated;
create policy user_screen_time_daily_owner_read on public.user_screen_time_daily
  for select to authenticated using (user_id = auth.uid());
grant select on public.user_screen_time_sections to authenticated;
create policy user_screen_time_sections_owner_read on public.user_screen_time_sections
  for select to authenticated using (user_id = auth.uid());

-- Sensitive lifecycle operations require a recent Auth reauthentication. The
-- data is preserved; deletion remains scheduled until a trusted worker finalizes it.
create or replace function public.require_recent_account_auth()
returns void language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare auth_time bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  auth_time := nullif(auth.jwt() ->> 'auth_time', '')::bigint;
  if auth_time is null or auth_time < extract(epoch from now() - interval '10 minutes')::bigint then
    raise exception 'Please sign in again before changing account ownership or control';
  end if;
end;
$$;
revoke all on function public.require_recent_account_auth() from public, anon, authenticated;

create or replace function public.deactivate_my_account(reason text default '')
returns uuid language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare request_id uuid;
declare current_status text;
begin
  perform public.require_recent_account_auth();
  select account_status into current_status from public.profiles where id = auth.uid() for update;
  if current_status is distinct from 'active' then
    raise exception 'This account cannot be deactivated';
  end if;
  insert into public.account_deactivation_requests(profile_id, reason)
  values (auth.uid(), left(coalesce(reason, ''), 1000)) returning id into request_id;
  update public.profiles set account_status = 'deactivated', updated_at = now() where id = auth.uid();
  insert into public.account_security_events(profile_id, actor_auth_id, event_type)
  values (auth.uid(), auth.uid(), 'deactivation_requested');
  return request_id;
end;
$$;
revoke all on function public.deactivate_my_account(text) from public, anon;
grant execute on function public.deactivate_my_account(text) to authenticated;

create or replace function public.reactivate_my_account()
returns boolean language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
begin
  perform public.require_recent_account_auth();
  update public.profiles set account_status = 'active', updated_at = now()
  where id = auth.uid() and account_status = 'deactivated';
  if not found then raise exception 'No deactivated account is available to reactivate'; end if;
  update public.account_deactivation_requests set status = 'reactivated', reactivated_at = now()
  where profile_id = auth.uid() and status = 'deactivated';
  insert into public.account_security_events(profile_id, actor_auth_id, event_type)
  values (auth.uid(), auth.uid(), 'account_reactivated');
  return true;
end;
$$;
revoke all on function public.reactivate_my_account() from public, anon;
grant execute on function public.reactivate_my_account() to authenticated;

create or replace function public.request_my_account_deletion(reason text default '')
returns uuid language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare request_id uuid;
declare current_status text;
begin
  perform public.require_recent_account_auth();
  select account_status into current_status from public.profiles where id = auth.uid() for update;
  if current_status is distinct from 'active' then
    raise exception 'This account cannot be scheduled for deletion';
  end if;
  insert into public.account_deletion_requests(profile_id, reason)
  values (auth.uid(), left(coalesce(reason, ''), 1000)) returning id into request_id;
  update public.profiles set account_status = 'pending_deletion', updated_at = now() where id = auth.uid();
  insert into public.account_security_events(profile_id, actor_auth_id, event_type)
  values (auth.uid(), auth.uid(), 'deletion_requested');
  return request_id;
end;
$$;
revoke all on function public.request_my_account_deletion(text) from public, anon;
grant execute on function public.request_my_account_deletion(text) to authenticated;

create or replace function public.cancel_my_account_deletion()
returns boolean language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
begin
  perform public.require_recent_account_auth();
  update public.account_deletion_requests set status = 'cancelled', cancelled_at = now()
  where profile_id = auth.uid() and status = 'pending' and scheduled_for > now();
  if not found then raise exception 'No cancellable deletion request was found'; end if;
  update public.profiles set account_status = 'active', updated_at = now()
  where id = auth.uid() and account_status = 'pending_deletion';
  insert into public.account_security_events(profile_id, actor_auth_id, event_type)
  values (auth.uid(), auth.uid(), 'deletion_cancelled');
  return true;
end;
$$;
revoke all on function public.cancel_my_account_deletion() from public, anon;
grant execute on function public.cancel_my_account_deletion() to authenticated;

create or replace function public.request_my_data_export(requested_format text)
returns uuid language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare request_id uuid;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
  if requested_format not in ('json', 'csv', 'zip') then raise exception 'Unsupported export format'; end if;
  if (select count(*) from public.data_export_requests where profile_id = auth.uid() and requested_at > now() - interval '24 hours') >= 3 then
    raise exception 'Export request limit reached. Try again later.';
  end if;
  insert into public.data_export_requests(profile_id, format) values (auth.uid(), requested_format) returning id into request_id;
  insert into public.account_security_events(profile_id, actor_auth_id, event_type)
  values (auth.uid(), auth.uid(), 'export_requested');
  return request_id;
end;
$$;
revoke all on function public.request_my_data_export(text) from public, anon;
grant execute on function public.request_my_data_export(text) to authenticated;

create or replace function public.record_screen_time_heartbeat(p_tab_id uuid, p_current_section text)
returns boolean language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare presence public.user_activity_presence%rowtype;
declare elapsed_seconds integer;
declare session_id uuid;
begin
  if auth.uid() is null or not public.is_active_user() then return false; end if;
  if p_current_section not in ('home', 'reels', 'explore', 'inbox', 'marketplace', 'services', 'communities', 'other') then
    p_current_section := 'other';
  end if;
  select * into presence from public.user_activity_presence where user_id = auth.uid() for update;
  if found and presence.tab_id <> p_tab_id and presence.heartbeat_at > now() - interval '45 seconds' then
    return false;
  end if;
  if not found or presence.tab_id <> p_tab_id then
    if found then
      update public.user_activity_sessions set ended_at = presence.heartbeat_at, last_seen_at = presence.heartbeat_at
      where id = presence.activity_session_id and user_id = auth.uid() and ended_at is null;
    end if;
    insert into public.user_activity_sessions(user_id) values (auth.uid()) returning id into session_id;
    insert into public.user_activity_presence(user_id, tab_id, activity_session_id, section)
    values (auth.uid(), p_tab_id, session_id, p_current_section)
    on conflict (user_id) do update set tab_id = excluded.tab_id,
      activity_session_id = excluded.activity_session_id, section = excluded.section, heartbeat_at = now();
    insert into public.user_screen_time_daily(user_id, activity_date, session_count)
    values (auth.uid(), (now() at time zone 'utc')::date, 1)
    on conflict (user_id, activity_date) do update set session_count = public.user_screen_time_daily.session_count + 1, updated_at = now();
    return true;
  end if;
  elapsed_seconds := least(30, greatest(0, floor(extract(epoch from now() - presence.heartbeat_at))::integer));
  if elapsed_seconds > 0 then
    update public.user_activity_sessions set last_seen_at = now(), duration_seconds = duration_seconds + elapsed_seconds
    where id = presence.activity_session_id and user_id = auth.uid() and ended_at is null;
    insert into public.user_screen_time_daily(user_id, activity_date, total_seconds)
    values (auth.uid(), (now() at time zone 'utc')::date, elapsed_seconds)
    on conflict (user_id, activity_date) do update set total_seconds = public.user_screen_time_daily.total_seconds + excluded.total_seconds, updated_at = now();
    insert into public.user_screen_time_sections(user_id, activity_date, section, total_seconds)
    values (auth.uid(), (now() at time zone 'utc')::date, presence.section, elapsed_seconds)
    on conflict (user_id, activity_date, section) do update set total_seconds = public.user_screen_time_sections.total_seconds + excluded.total_seconds, updated_at = now();
  end if;
  update public.user_activity_presence set section = p_current_section, heartbeat_at = now()
  where user_id = auth.uid() and user_activity_presence.tab_id = p_tab_id;
  return true;
end;
$$;
revoke all on function public.record_screen_time_heartbeat(uuid, text) from public, anon;
grant execute on function public.record_screen_time_heartbeat(uuid, text) to authenticated;

create or replace function public.stop_screen_time_session(p_tab_id uuid)
returns boolean language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare presence public.user_activity_presence%rowtype;
declare elapsed_seconds integer;
begin
  if auth.uid() is null then return false; end if;
  select * into presence from public.user_activity_presence p
  where p.user_id = auth.uid() and p.tab_id = p_tab_id for update;
  if not found then return false; end if;
  elapsed_seconds := least(30, greatest(0, floor(extract(epoch from now() - presence.heartbeat_at))::integer));
  if elapsed_seconds > 0 then
    update public.user_activity_sessions set last_seen_at = now(), duration_seconds = duration_seconds + elapsed_seconds
    where id = presence.activity_session_id and user_id = auth.uid() and ended_at is null;
    insert into public.user_screen_time_daily(user_id, activity_date, total_seconds)
    values (auth.uid(), (now() at time zone 'utc')::date, elapsed_seconds)
    on conflict (user_id, activity_date) do update set total_seconds = public.user_screen_time_daily.total_seconds + excluded.total_seconds, updated_at = now();
    insert into public.user_screen_time_sections(user_id, activity_date, section, total_seconds)
    values (auth.uid(), (now() at time zone 'utc')::date, presence.section, elapsed_seconds)
    on conflict (user_id, activity_date, section) do update set total_seconds = public.user_screen_time_sections.total_seconds + excluded.total_seconds, updated_at = now();
  end if;
  update public.user_activity_sessions set ended_at = now(), last_seen_at = now()
  where id = presence.activity_session_id and user_id = auth.uid() and ended_at is null;
  delete from public.user_activity_presence where user_id = auth.uid() and user_activity_presence.tab_id = p_tab_id;
  return true;
end;
$$;
revoke all on function public.stop_screen_time_session(uuid) from public, anon;
grant execute on function public.stop_screen_time_session(uuid) to authenticated;

create or replace function public.admin_get_screen_time(
  start_on date default ((now() at time zone 'utc')::date - 6),
  end_on date default (now() at time zone 'utc')::date,
  search_term text default ''
)
returns jsonb language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare result jsonb;
declare normalized_search text := lower(trim(coalesce(search_term, '')));
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required'; end if;
  if start_on is null or end_on is null or end_on < start_on or end_on - start_on > 366 then
    raise exception 'Invalid screen-time date range';
  end if;

  with matching_users as (
    select p.id, p.name, p.username, p.account_status, p.created_at
    from public.profiles p
    where normalized_search = '' or lower(p.name) like '%' || normalized_search || '%'
      or lower(p.username) like '%' || normalized_search || '%' or p.id::text = normalized_search
  ), daily_totals as (
    select d.user_id, sum(d.total_seconds)::bigint as total_seconds,
      sum(d.session_count)::bigint as session_count
    from public.user_screen_time_daily d
    where d.activity_date between start_on and end_on
    group by d.user_id
  ), session_totals as (
    select s.user_id, max(s.last_seen_at) as last_active_at
    from public.user_activity_sessions s
    where s.started_at < ((end_on + 1)::timestamp at time zone 'utc')
      and s.started_at >= (start_on::timestamp at time zone 'utc')
    group by s.user_id
  ), user_totals as (
    select mu.id, mu.name, mu.username, mu.account_status, mu.created_at,
      coalesce(d.total_seconds, 0)::bigint as total_seconds,
      coalesce(d.session_count, 0)::bigint as session_count,
      s.last_active_at
    from matching_users mu
    left join daily_totals d on d.user_id = mu.id
    left join session_totals s on s.user_id = mu.id
  ), section_totals as (
    select sec.section, sum(sec.total_seconds)::bigint as total_seconds
    from public.user_screen_time_sections sec
    join matching_users mu on mu.id = sec.user_id
    where sec.activity_date between start_on and end_on
    group by sec.section
  )
  select jsonb_build_object(
    'total_users', (select count(*) from matching_users),
    'active_users', (select count(*) from user_totals where total_seconds > 0),
    'active_users_today', (select count(distinct d.user_id) from public.user_screen_time_daily d join matching_users mu on mu.id = d.user_id where d.activity_date = (now() at time zone 'utc')::date and d.total_seconds > 0),
    'active_users_this_week', (select count(distinct d.user_id) from public.user_screen_time_daily d join matching_users mu on mu.id = d.user_id where d.activity_date between ((now() at time zone 'utc')::date - 6) and (now() at time zone 'utc')::date and d.total_seconds > 0),
    'total_seconds', coalesce((select sum(total_seconds) from user_totals), 0),
    'average_seconds', coalesce((select round(avg(total_seconds)) from user_totals where total_seconds > 0), 0),
    'daily_totals', coalesce((select jsonb_agg(jsonb_build_object('activity_date', activity_date, 'total_seconds', total_seconds, 'active_users', active_users) order by activity_date)
      from (select d.activity_date, sum(d.total_seconds)::bigint as total_seconds, count(distinct d.user_id)::bigint as active_users
        from public.user_screen_time_daily d join matching_users mu on mu.id = d.user_id
        where d.activity_date between start_on and end_on group by d.activity_date) daily), '[]'::jsonb),
    'section_totals', coalesce((select jsonb_object_agg(section, total_seconds) from section_totals), '{}'::jsonb),
    'users', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'name', name, 'username', username, 'account_status', account_status,
      'created_at', created_at, 'total_seconds', total_seconds,
      'session_count', session_count, 'last_active_at', last_active_at
    ) order by total_seconds desc, name) from (select * from user_totals order by total_seconds desc, name limit 500) ranked), '[]'::jsonb)
  ) into result;

  if normalized_search <> '' then
    insert into public.account_security_events(profile_id, actor_auth_id, event_type, metadata)
    select mu.id, auth.uid(), 'admin_screen_time_viewed', jsonb_build_object('start_on', start_on, 'end_on', end_on)
    from public.profiles mu
    where lower(mu.name) like '%' || normalized_search || '%'
      or lower(mu.username) like '%' || normalized_search || '%' or mu.id::text = normalized_search
    order by mu.name limit 500;
  end if;
  return result;
end;
$$;
revoke all on function public.admin_get_screen_time(date, date, text) from public, anon;
grant execute on function public.admin_get_screen_time(date, date, text) to authenticated;

notify pgrst, 'reload schema';
commit;