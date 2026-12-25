begin;

-- Reinstall the follow/request RPC in the ordered migration chain so projects
-- upgraded through numbered migrations do not depend on an older bootstrap run.
create or replace function public.request_or_follow_user(target_user uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  me uuid := auth.uid();
  target_private boolean;
  actor_name text;
begin
  if me is null or target_user is null or me = target_user then
    raise exception 'A valid user is required';
  end if;
  if not public.is_active_user() then
    raise exception 'Your account is not active';
  end if;
  if not exists (select 1 from public.profiles p where p.id = target_user and p.account_status = 'active') then
    raise exception 'This account is not available';
  end if;
  if exists (
    select 1 from public.blocked_users b
    where (b.user_id = me and b.blocked_user_id = target_user)
       or (b.user_id = target_user and b.blocked_user_id = me)
  ) then
    raise exception 'This action is unavailable for this account';
  end if;
  if exists (select 1 from public.follows f where f.follower = me and f.followed = target_user) then
    return 'following';
  end if;

  select p.is_private into target_private from public.profiles p where p.id = target_user;
  if target_private is null then raise exception 'Account not found'; end if;
  select p.name into actor_name from public.profiles p where p.id = me;

  if target_private then
    insert into public.follow_requests (requester, target, status, updated_at)
    values (me, target_user, 'pending', now())
    on conflict (requester, target) do update
      set status = 'pending', updated_at = now()
      where public.follow_requests.status <> 'pending';
    perform public.notify_user(
      target_user, me, 'follow_request',
      coalesce(actor_name, 'Someone') || ' requested to follow you',
      'Review this follow request in your Notifications.', 'profile', me::text
    );
    return 'requested';
  end if;

  insert into public.follows (follower, followed) values (me, target_user)
  on conflict (follower, followed) do nothing;
  return 'following';
end;
$$;

revoke all on function public.request_or_follow_user(uuid) from public, anon;
grant execute on function public.request_or_follow_user(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
