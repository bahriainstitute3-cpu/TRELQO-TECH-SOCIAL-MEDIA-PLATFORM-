-- Lets an administrator switch a member's owned reward on or off. Every change is audited.
create or replace function public.admin_set_user_reward_active(target_user uuid, item text, active_now boolean)
returns void
language plpgsql security definer
set search_path = public, auth, pg_temp
set row_security = off
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  update public.reward_inventory set is_active = active_now
  where user_id = target_user and item_key = item and (expires_at is null or expires_at > now());
  if not found then raise exception 'This member has no unexpired copy of that reward'; end if;
  update public.user_feature_entitlements set is_active = active_now, updated_at = now()
  where user_id = target_user and item_key = item and (expires_at is null or expires_at > now());
  if item = 'diamond_verified' then
    perform set_config('trelqo.allow_reward_badge_update', 'on', true);
    update public.profiles set reward_badge = case when active_now then 'diamond' else null end where id = target_user;
    perform set_config('trelqo.allow_reward_badge_update', 'off', true);
  end if;
  insert into public.reward_admin_audit(admin_id, action, target, details)
  values (auth.uid(), case when active_now then 'reward_activated' else 'reward_deactivated' end, item,
          jsonb_build_object('user_id', target_user));
end;
$$;
revoke all on function public.admin_set_user_reward_active(uuid, text, boolean) from public, anon;
grant execute on function public.admin_set_user_reward_active(uuid, text, boolean) to authenticated;
notify pgrst, 'reload schema';
