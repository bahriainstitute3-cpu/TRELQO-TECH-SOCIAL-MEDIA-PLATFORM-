-- Lets signed-in members see the ACTIVE cosmetic rewards of another profile.
-- Only visual feature names are returned: no coins, prices or purchase history.
create or replace function public.get_profile_cosmetics(target_user uuid)
returns setof text
language sql stable security definer
set search_path = public, auth, pg_temp
set row_security = off
as $$
  select distinct e.feature_key
  from public.user_feature_entitlements e
  where auth.uid() is not null
    and e.user_id = target_user
    and e.is_active
    and (e.expires_at is null or e.expires_at > now())
    and e.feature_key in ('profile_frame','animated_border','neon_username','profile_background_options','profile_decoration',
      'profile_banner','profile_personalization','special_post_decorations')
    and not exists (
      select 1 from public.blocked_users b
      where (b.user_id = auth.uid() and b.blocked_user_id = target_user)
         or (b.user_id = target_user and b.blocked_user_id = auth.uid())
    );
$$;
revoke all on function public.get_profile_cosmetics(uuid) from public, anon;
grant execute on function public.get_profile_cosmetics(uuid) to authenticated;
notify pgrst, 'reload schema';
