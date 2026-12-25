begin;

-- Keep every existing ledger row and derive all wallet cards from one ledger
-- scan. Legacy partial publication rows belong to their original post or reel;
-- they are not extra rewards and must not disappear from the breakdown.
create or replace function public.get_my_reward_wallet_summary()
returns jsonb language plpgsql stable security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare
  uid uuid := auth.uid();
  result jsonb;
begin
  if uid is null or not public.is_active_user() then
    raise exception 'Active account required' using errcode = '42501';
  end if;

  with ledger as (
    select t.amount, t.created_at, t.entry_type, t.content_type
    from public.coin_transactions t
    where t.user_id = uid
  ), totals as (
    select
      coalesce(sum(amount), 0)::bigint as balance,
      coalesce(sum(amount) filter (where amount > 0), 0)::bigint as total_earned,
      coalesce(-sum(amount) filter (where amount < 0), 0)::bigint as total_spent,
      coalesce(sum(amount) filter (where amount > 0 and created_at >= date_trunc('day', now())), 0)::bigint as earned_today,
      coalesce(sum(amount) filter (where amount > 0 and created_at >= date_trunc('week', now())), 0)::bigint as earned_week,
      coalesce(sum(amount) filter (where amount > 0 and created_at >= date_trunc('month', now())), 0)::bigint as earned_month,
      coalesce(sum(amount) filter (where amount > 0 and content_type = 'post'
        and entry_type in ('publication_reward', 'legacy_publication_duplicate')), 0)::bigint as coins_from_posts,
      coalesce(sum(amount) filter (where amount > 0 and content_type = 'reel'
        and entry_type in ('publication_reward', 'legacy_publication_duplicate')), 0)::bigint as coins_from_reels,
      coalesce(sum(amount) filter (where amount > 0 and (
        content_type is null or content_type not in ('post', 'reel')
        or entry_type not in ('publication_reward', 'legacy_publication_duplicate')
      )), 0)::bigint as other_coins_earned
    from ledger
  )
  select jsonb_build_object(
    'balance', totals.balance,
    'total_earned', totals.total_earned,
    'total_spent', totals.total_spent,
    'earned_today', totals.earned_today,
    'earned_week', totals.earned_week,
    'earned_month', totals.earned_month,
    'total_posts', (select count(*) from public.posts p where p.owner = uid and p.media_type <> 'video'),
    'total_reels', (select count(*) from public.posts p where p.owner = uid and p.media_type = 'video'),
    'coins_from_posts', totals.coins_from_posts,
    'coins_from_reels', totals.coins_from_reels,
    'other_coins_earned', totals.other_coins_earned
  ) into result
  from totals;

  return result;
end;
$$;
revoke all on function public.get_my_reward_wallet_summary() from public, anon;
grant execute on function public.get_my_reward_wallet_summary() to authenticated;

-- Return the same publication breakdown per account to the admin dashboard.
drop function if exists public.admin_rewards_ledger_users(text, text, integer, integer);
create function public.admin_rewards_ledger_users(
  search_text text default '', sort_key text default 'balance_desc', page_size integer default 50, page_offset integer default 0)
returns table(
  user_id uuid, username text, display_name text, email text, avatar_url text,
  balance bigint, cached_balance bigint, correct_balance bigint, difference bigint,
  total_earned bigint, total_spent bigint, coins_from_posts bigint, coins_from_reels bigint,
  other_coins_earned bigint, total_posts bigint, total_reels bigint,
  achievement_count bigint, feature_count bigint, created_at timestamptz
)
language plpgsql stable security definer
set search_path = public, auth, pg_temp set row_security = off as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if sort_key not in ('balance_desc', 'balance_asc', 'earned_desc', 'recent') then
    raise exception 'Unsupported sort';
  end if;

  return query
  select
    p.id, p.username::text, p.name::text, u.email, p.avatar_url,
    coalesce(sum(t.amount), 0)::bigint,
    coalesce(w.balance, 0)::bigint,
    (coalesce((select sum(tx.amount) from public.coin_transactions tx where tx.user_id = p.id
      and tx.entry_type not in ('publication_reward', 'publication_reversal', 'legacy_publication_duplicate')
      and tx.reason not in ('Published post', 'Published reel', 'Daily qualifying post',
        'Achievement: First Post Published', 'Achievement: First Reel Uploaded')), 0)
      + 5 * (select count(*) from public.posts post where post.owner = p.id and post.media_type <> 'video')
      + 5 * (select count(*) from public.posts reel where reel.owner = p.id and reel.media_type = 'video'))::bigint,
    ((coalesce((select sum(tx.amount) from public.coin_transactions tx where tx.user_id = p.id
      and tx.entry_type not in ('publication_reward', 'publication_reversal', 'legacy_publication_duplicate')
      and tx.reason not in ('Published post', 'Published reel', 'Daily qualifying post',
        'Achievement: First Post Published', 'Achievement: First Reel Uploaded')), 0)
      + 5 * (select count(*) from public.posts post where post.owner = p.id and post.media_type <> 'video')
      + 5 * (select count(*) from public.posts reel where reel.owner = p.id and reel.media_type = 'video'))
      - coalesce(w.balance, 0))::bigint,
    coalesce(sum(t.amount) filter (where t.amount > 0), 0)::bigint,
    coalesce(-sum(t.amount) filter (where t.amount < 0), 0)::bigint,
    coalesce(sum(t.amount) filter (where t.amount > 0 and t.content_type = 'post'
      and t.entry_type in ('publication_reward', 'legacy_publication_duplicate')), 0)::bigint,
    coalesce(sum(t.amount) filter (where t.amount > 0 and t.content_type = 'reel'
      and t.entry_type in ('publication_reward', 'legacy_publication_duplicate')), 0)::bigint,
    coalesce(sum(t.amount) filter (where t.amount > 0 and (
      t.content_type is null or t.content_type not in ('post', 'reel')
      or t.entry_type not in ('publication_reward', 'legacy_publication_duplicate')
    )), 0)::bigint,
    (select count(*) from public.posts post where post.owner = p.id and post.media_type <> 'video'),
    (select count(*) from public.posts reel where reel.owner = p.id and reel.media_type = 'video'),
    (select count(*) from public.user_reward_achievements a where a.user_id = p.id),
    (select count(*) from public.reward_inventory i where i.user_id = p.id),
    p.created_at
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.coin_wallets w on w.user_id = p.id
  left join public.coin_transactions t on t.user_id = p.id
  where p.account_status = 'active'
    and (coalesce(search_text, '') = '' or p.username ilike '%' || search_text || '%'
      or p.name ilike '%' || search_text || '%' or u.email ilike '%' || search_text || '%')
  group by p.id, p.username, p.name, u.email, p.avatar_url, w.balance, p.created_at
  order by
    case when sort_key = 'balance_desc' then coalesce(sum(t.amount), 0) end desc,
    case when sort_key = 'balance_asc' then coalesce(sum(t.amount), 0) end asc,
    case when sort_key = 'earned_desc' then coalesce(sum(t.amount) filter (where t.amount > 0), 0) end desc,
    case when sort_key = 'recent' then extract(epoch from p.created_at) end desc,
    p.id
  limit greatest(1, least(page_size, 100)) offset greatest(page_offset, 0);
end;
$$;
revoke all on function public.admin_rewards_ledger_users(text, text, integer, integer) from public, anon;
grant execute on function public.admin_rewards_ledger_users(text, text, integer, integer) to authenticated;

-- The global admin totals use the same classification, so every positive
-- transaction belongs to posts, reels, or other exactly once.
create or replace function public.admin_rewards_overview()
returns jsonb language plpgsql stable security definer
set search_path = public, auth, pg_temp set row_security = off as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'users', (select count(*) from public.profiles where account_status = 'active'),
    'coins_in_circulation', (select coalesce(sum(w.net), 0) from
      (select sum(t.amount) net from public.coin_transactions t group by t.user_id) w),
    'coins_earned', (select coalesce(sum(amount), 0) from public.coin_transactions where amount > 0),
    'coins_spent', (select coalesce(-sum(amount), 0) from public.coin_transactions where amount < 0),
    'available_rewards', (select count(*) from public.reward_catalog where enabled and archived_at is null),
    'features_unlocked', (select count(*) from public.reward_inventory),
    'total_purchases', (select count(*) from public.reward_purchase_history),
    'active_entitlements', (select count(*) from public.user_feature_entitlements
      where is_active and (expires_at is null or expires_at > now())),
    'daily_activity', (select coalesce(sum(amount), 0) from public.coin_transactions where created_at >= date_trunc('day', now())),
    'weekly_activity', (select coalesce(sum(amount), 0) from public.coin_transactions where created_at >= date_trunc('week', now())),
    'monthly_activity', (select coalesce(sum(amount), 0) from public.coin_transactions where created_at >= date_trunc('month', now())),
    'posts_published', (select count(*) from public.posts where media_type <> 'video'),
    'reels_published', (select count(*) from public.posts where media_type = 'video'),
    'coins_from_posts', (select coalesce(sum(amount), 0) from public.coin_transactions
      where amount > 0 and content_type = 'post' and entry_type in ('publication_reward', 'legacy_publication_duplicate')),
    'coins_from_reels', (select coalesce(sum(amount), 0) from public.coin_transactions
      where amount > 0 and content_type = 'reel' and entry_type in ('publication_reward', 'legacy_publication_duplicate')),
    'other_coins_earned', (select coalesce(sum(amount), 0) from public.coin_transactions
      where amount > 0 and (content_type is null or content_type not in ('post', 'reel')
        or entry_type not in ('publication_reward', 'legacy_publication_duplicate'))),
    'diamond_purchases', (select count(*) from public.reward_purchase_history where item_key = 'diamond_verified')
  );
end;
$$;
revoke all on function public.admin_rewards_overview() from public, anon;
grant execute on function public.admin_rewards_overview() to authenticated;

notify pgrst, 'reload schema';
commit;
