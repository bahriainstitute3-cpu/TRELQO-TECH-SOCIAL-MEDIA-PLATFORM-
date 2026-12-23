begin;

create table if not exists public.profile_view_events (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  viewed_on date not null default (timezone('utc', now())::date),
  primary key (profile_id, viewer_id, viewed_on),
  constraint profile_view_not_self check (profile_id <> viewer_id)
);

create index if not exists profile_view_events_profile_idx
  on public.profile_view_events (profile_id, viewed_on desc);

alter table public.profile_view_events enable row level security;
revoke all on public.profile_view_events from anon, authenticated;

create or replace function public.record_profile_view(target_user uuid)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  me uuid := auth.uid();
  total_views bigint;
begin
  if me is null or not public.is_active_user() then
    raise exception 'Authentication required';
  end if;
  if target_user is null or not exists (
    select 1 from public.profiles p
    where p.id = target_user and p.account_status = 'active'
  ) then
    raise exception 'Profile is not available';
  end if;
  if target_user <> me and not exists (
    select 1 from public.profiles p
    where p.id = target_user and not p.is_private
  ) and not exists (
    select 1 from public.follows f where f.follower = me and f.followed = target_user
  ) then
    raise exception 'This profile is private';
  end if;
  if target_user <> me and exists (
    select 1 from public.blocked_users b
    where (b.user_id = me and b.blocked_user_id = target_user)
       or (b.user_id = target_user and b.blocked_user_id = me)
  ) then
    raise exception 'This profile is not available';
  end if;
  if target_user <> me then
    insert into public.profile_view_events (profile_id, viewer_id)
    values (target_user, me)
    on conflict do nothing;
  end if;
  select count(*) into total_views
  from public.profile_view_events e
  where e.profile_id = target_user;
  return total_views;
end;
$$;

revoke all on function public.record_profile_view(uuid) from public, anon;
grant execute on function public.record_profile_view(uuid) to authenticated;

commit;
