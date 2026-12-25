begin;

-- Keep the established category keys, but give the live store the requested
-- ten-category taxonomy. Existing catalog items remain attached and editable.
insert into public.reward_categories(category_key, name, description, active) values
  ('starter', 'Starter', 'Everyday upgrades to get started.' , true),
  ('profile', 'Profile', 'Personalize your TRELQO profile.', true),
  ('social', 'Social', 'Tools for connecting and sharing.', true),
  ('creator', 'Creator', 'Tools for publishing and growing.', true),
  ('ai', 'AI', 'AI powered creator features.', true),
  ('marketplace', 'Marketplace', 'Tools for buyers and sellers.', true),
  ('messaging', 'Messaging', 'Enhancements for conversations.', true),
  ('premium', 'Premium', 'Premium platform features.', true),
  ('exclusive', 'Exclusive', 'Limited and exclusive rewards.', true),
  ('diamond', 'Diamond', 'The highest tier collectible rewards.', true)
on conflict (category_key) do update set name = excluded.name,
  description = excluded.description, active = true;

update public.reward_categories set active = false
where category_key in ('advanced') and category_key not in
  ('starter','profile','social','creator','ai','marketplace','messaging','premium','exclusive','diamond');

-- Give existing catalog records an appropriate live category without changing
-- their feature, image, price, purchase history, or availability.
update public.reward_catalog
set category_key = case
  when feature_key = 'diamond_verified' then 'diamond'
  when item_key like '%marketplace%' then 'marketplace'
  when item_key like '%message%' or item_key like '%chat%' then 'messaging'
  when item_key like '%ai%' then 'ai'
  when item_key like '%creator%' or item_key like '%content%' or item_key like '%analytics%' then 'creator'
  when item_key like '%fan%' or item_key like '%social%' or item_key like '%community%' then 'social'
  when item_key like '%profile%' or item_key like '%background%' then 'profile'
  when category_key = 'premium' then 'premium'
  else 'starter'
end
where category_key not in ('starter','profile','social','creator','ai','marketplace','messaging','premium','exclusive','diamond');

-- Derive wallet totals from the immutable ledger. Publication counts and
-- publication coin totals follow recognized publication reward claims, while
-- all other positive transactions remain included in lifetime earnings.
create or replace function public.get_my_reward_wallet_summary()
returns jsonb language plpgsql stable security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not public.is_active_user() then
    raise exception 'Active account required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'balance', coalesce((select w.balance from public.coin_wallets w where w.user_id = uid), 0),
    'total_earned', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount > 0), 0),
    'total_spent', coalesce(-(select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount < 0), 0),
    'earned_today', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount > 0 and t.created_at >= date_trunc('day', now())), 0),
    'earned_week', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount > 0 and t.created_at >= date_trunc('week', now())), 0),
    'earned_month', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount > 0 and t.created_at >= date_trunc('month', now())), 0),
    'total_posts', (select count(*) from public.posts p where p.owner = uid and p.media_type <> 'video'),
    'total_reels', (select count(*) from public.posts p where p.owner = uid and p.media_type = 'video'),
    'coins_from_posts', coalesce((select sum(t.amount) from public.coin_transactions t
      where t.user_id = uid and t.amount > 0 and t.reason = 'Published post'), 0),
    'coins_from_reels', coalesce((select sum(t.amount) from public.coin_transactions t
      where t.user_id = uid and t.amount > 0 and t.reason = 'Published reel'), 0),
    'other_coins_earned', coalesce((select sum(t.amount) from public.coin_transactions t
      where t.user_id = uid and t.amount > 0 and coalesce(t.reason, '') not in ('Published post','Published reel')), 0)
  );
end;
$$;
revoke all on function public.get_my_reward_wallet_summary() from public, anon;
grant execute on function public.get_my_reward_wallet_summary() to authenticated;

notify pgrst, 'reload schema';
commit;
