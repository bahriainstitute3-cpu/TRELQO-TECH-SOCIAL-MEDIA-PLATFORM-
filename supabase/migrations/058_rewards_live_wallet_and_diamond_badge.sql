begin;

-- The existing coin wallet and transaction ledger remain authoritative.
-- This small claim table only prevents repeated content from being paid twice.
create table if not exists public.published_content_coin_claims (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content_fingerprint text not null,
  first_post_id uuid not null,
  transaction_id uuid references public.coin_transactions(id),
  created_at timestamptz not null default now(),
  unique(user_id, content_fingerprint)
);
alter table public.published_content_coin_claims enable row level security;
revoke all on public.published_content_coin_claims from public, anon, authenticated;
create index if not exists published_content_coin_claims_transaction_idx
  on public.published_content_coin_claims(transaction_id) where transaction_id is not null;

-- Existing content is marked as already published without changing historical
-- balances or transactions. Deleting it later does not make it rewardable again.
insert into public.published_content_coin_claims(user_id, content_fingerprint, first_post_id)
select distinct on (p.owner, fp.value) p.owner, fp.value, p.id
from public.posts p
cross join lateral (select public.verified_activity_fingerprint(p.content, p.media_urls, p.media_url, p.media_type) as value) fp
where nullif(btrim(coalesce(p.content, '')), '') is not null
   or nullif(btrim(coalesce(p.media_url, '')), '') is not null
   or exists(select 1 from unnest(coalesce(p.media_urls, '{}'::text[])) media where nullif(btrim(media), '') is not null)
order by p.owner, fp.value, p.created_at, p.id
on conflict (user_id, content_fingerprint) do nothing;

create or replace function public.award_coins_for_published_content()
returns trigger language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare
  fingerprint text;
  claim_id bigint;
  transaction_uuid uuid;
  reward_reason text;
begin
  if not exists(select 1 from public.profiles p where p.id = new.owner and p.account_status = 'active') then
    return new;
  end if;
  if nullif(btrim(coalesce(new.content, '')), '') is null
     and nullif(btrim(coalesce(new.media_url, '')), '') is null
     and not exists(select 1 from unnest(coalesce(new.media_urls, '{}'::text[])) media where nullif(btrim(media), '') is not null) then
    return new;
  end if;

  fingerprint := public.verified_activity_fingerprint(new.content, new.media_urls, new.media_url, new.media_type);
  reward_reason := case when new.media_type = 'video' then 'Published reel' else 'Published post' end;

  insert into public.published_content_coin_claims(user_id, content_fingerprint, first_post_id)
  values (new.owner, fingerprint, new.id)
  on conflict (user_id, content_fingerprint) do nothing
  returning id into claim_id;
  if claim_id is null then return new; end if;

  insert into public.coin_wallets(user_id) values(new.owner) on conflict (user_id) do nothing;
  insert into public.coin_transactions(user_id, amount, reason, reference_key)
  values(new.owner, 5, reward_reason, 'published-content:' || fingerprint)
  on conflict (user_id, reference_key) do nothing
  returning id into transaction_uuid;
  if transaction_uuid is null then return new; end if;

  update public.coin_wallets
  set balance = balance + 5, total_earned = total_earned + 5, updated_at = now()
  where user_id = new.owner;
  update public.published_content_coin_claims set transaction_id = transaction_uuid where id = claim_id;
  return new;
end;
$$;
revoke all on function public.award_coins_for_published_content() from public, anon, authenticated;
drop trigger if exists posts_published_content_coin_reward on public.posts;
create trigger posts_published_content_coin_reward
after insert on public.posts for each row execute function public.award_coins_for_published_content();

alter table public.profiles add column if not exists reward_badge text;
alter table public.profiles drop constraint if exists profiles_reward_badge_check;
alter table public.profiles add constraint profiles_reward_badge_check
  check (reward_badge is null or reward_badge in ('diamond'));

create or replace function public.protect_reward_badge_profile_field()
returns trigger language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
begin
  if auth.uid() is not null and not public.is_admin()
     and coalesce(current_setting('trelqo.allow_reward_badge_update', true), 'off') <> 'on'
     and new.reward_badge is distinct from old.reward_badge then
    raise exception 'Collectible reward badges are managed by reward purchases';
  end if;
  return new;
end;
$$;
revoke all on function public.protect_reward_badge_profile_field() from public, anon, authenticated;
drop trigger if exists protect_reward_badge_profile on public.profiles;
create trigger protect_reward_badge_profile before update of reward_badge on public.profiles
for each row execute function public.protect_reward_badge_profile_field();

create or replace function public.purchase_reward(item text, request_id uuid)
returns integer language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare
  uid uuid := auth.uid();
  v_request_id uuid := request_id;
  reward_row public.reward_catalog%rowtype;
  next_balance integer;
  owned_count integer;
  sold_count integer;
  expires timestamptz;
  purchase_id uuid := gen_random_uuid();
  transaction_uuid uuid;
begin
  if uid is null or not public.is_active_user() then raise exception 'Active account required' using errcode = '42501'; end if;
  if v_request_id is null then raise exception 'Purchase request ID is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text || v_request_id::text, 0));
  if exists(select 1 from public.reward_purchase_history h where h.user_id = uid and h.request_id = v_request_id) then
    return coalesce((select balance from public.coin_wallets where user_id = uid), 0);
  end if;
  select * into reward_row from public.reward_catalog where item_key = item for update;
  if not found or not reward_row.enabled or reward_row.archived_at is not null then raise exception 'This reward is unavailable'; end if;
  if reward_row.available_from is not null and reward_row.available_from > now() then raise exception 'This reward is not available yet'; end if;
  if reward_row.available_until is not null and reward_row.available_until <= now() then raise exception 'This reward is no longer available'; end if;
  if item = 'diamond_verified' and (reward_row.feature_key <> 'diamond_verified' or reward_row.duration_days is not null) then
    raise exception 'Diamond Verified must remain a permanent collectible badge';
  end if;
  select count(*) into owned_count from public.reward_purchase_history where user_id = uid and item_key = item;
  if owned_count >= reward_row.per_user_limit then raise exception 'Purchase limit reached'; end if;
  if reward_row.max_supply is not null then
    select count(*) into sold_count from public.reward_purchase_history where item_key = item;
    if sold_count >= reward_row.max_supply then raise exception 'This reward is sold out'; end if;
  end if;

  insert into public.coin_wallets(user_id) values(uid) on conflict(user_id) do nothing;
  update public.coin_wallets set balance = balance - reward_row.price, updated_at = now()
  where user_id = uid and balance >= reward_row.price returning balance into next_balance;
  if next_balance is null then
    raise exception 'Not enough coins. You need % more coins.',
      greatest(reward_row.price - coalesce((select balance from public.coin_wallets where user_id = uid), 0), 0);
  end if;

  expires := case when reward_row.duration_days is null then null else now() + make_interval(days => reward_row.duration_days) end;
  insert into public.reward_inventory(user_id, item_key, purchase_price, expires_at, is_active)
  values(uid, item, reward_row.price, expires, true)
  on conflict(user_id, item_key) do update set purchased_at = now(), purchase_price = excluded.purchase_price,
    expires_at = excluded.expires_at, is_active = true;
  insert into public.user_feature_entitlements(user_id, feature_key, item_key, expires_at)
  values(uid, reward_row.feature_key, item, expires)
  on conflict(user_id, feature_key, item_key) do update set is_active = true, starts_at = now(),
    expires_at = excluded.expires_at, updated_at = now();
  insert into public.coin_transactions(user_id, amount, reason, reference_key)
  values(uid, -reward_row.price, 'Reward store purchase: ' || reward_row.name, 'purchase:' || item || ':' || purchase_id::text)
  returning id into transaction_uuid;
  insert into public.reward_purchase_history(id, user_id, item_key, request_id, purchase_price, transaction_id, expires_at)
  values(purchase_id, uid, item, v_request_id, reward_row.price, transaction_uuid, expires);
  if item = 'diamond_verified' then
    perform set_config('trelqo.allow_reward_badge_update', 'on', true);
    update public.profiles set reward_badge = 'diamond' where id = uid;
    perform set_config('trelqo.allow_reward_badge_update', 'off', true);
  end if;
  insert into public.reward_admin_audit(admin_id, action, target, details)
  values(uid, 'reward_purchased', item, jsonb_build_object('user_id', uid, 'price', reward_row.price, 'feature_key', reward_row.feature_key));
  return next_balance;
end;
$$;
revoke all on function public.purchase_reward(text, uuid) from public, anon;
grant execute on function public.purchase_reward(text, uuid) to authenticated;

create or replace function public.set_reward_feature_active(item text, active_now boolean)
returns void language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not public.is_active_user() then raise exception 'Active account required' using errcode = '42501'; end if;
  update public.reward_inventory set is_active = active_now
  where user_id = uid and item_key = item and (expires_at is null or expires_at > now());
  if not found then raise exception 'An active owned reward is required'; end if;
  update public.user_feature_entitlements set is_active = active_now, updated_at = now()
  where user_id = uid and item_key = item and (expires_at is null or expires_at > now());
  if item = 'diamond_verified' then
    perform set_config('trelqo.allow_reward_badge_update', 'on', true);
    update public.profiles set reward_badge = case when active_now then 'diamond' else null end where id = uid;
    perform set_config('trelqo.allow_reward_badge_update', 'off', true);
  end if;
end;
$$;
revoke all on function public.set_reward_feature_active(text, boolean) from public, anon;
grant execute on function public.set_reward_feature_active(text, boolean) to authenticated;

insert into public.reward_categories(category_key, name, description) values
  ('starter', 'Starter', 'Affordable profile and community extras.'),
  ('advanced', 'Advanced', 'Tools for growing creators and sellers.'),
  ('premium', 'Premium', 'High tier creator and marketplace rewards.'),
  ('diamond', 'Diamond', 'Exclusive collectible reward badges.')
on conflict (category_key) do nothing;

insert into public.reward_catalog(item_key, name, description, price, enabled, feature_key, category_key, icon_url, featured)
values
  ('basic_profile_customization', 'Basic Profile Customization', 'Unlock an extra profile frame treatment.', 50, true, 'profile_frame', 'starter', null, false),
  ('custom_story_stickers', 'Custom Story Stickers', 'Unlock the custom sticker reward entitlement.', 75, true, 'custom_story_stickers', 'starter', null, false),
  ('extra_saved_collections', 'Extra Saved Collections', 'Unlock expanded saved collection access.', 100, true, 'extra_saved_collections', 'starter', null, false),
  ('profile_background_options', 'Profile Background Options', 'Unlock additional profile background choices.', 100, true, 'profile_background_options', 'starter', null, false),
  ('special_post_decorations', 'Special Post Decorations', 'Unlock collectible post decoration options.', 125, true, 'special_post_decorations', 'starter', null, false),
  ('profile_personalization', 'Additional Profile Personalization', 'Unlock more profile personalization options.', 150, true, 'profile_personalization', 'starter', null, false),
  ('advanced_creator_analytics', 'Advanced Creator Analytics', 'Unlock advanced creator analytics entitlement.', 500, true, 'advanced_creator_analytics', 'advanced', null, false),
  ('creator_portfolio', 'Creator Portfolio', 'Unlock creator portfolio tools.', 600, true, 'creator_portfolio', 'advanced', null, false),
  ('advanced_content_insights', 'Advanced Content Insights', 'Unlock deeper content insight tools.', 700, true, 'advanced_content_insights', 'advanced', null, false),
  ('fan_club_creation', 'Fan Club Creation', 'Unlock fan community creation tools.', 800, true, 'fan_club_creation', 'advanced', null, false),
  ('advanced_marketplace_tools', 'Advanced Marketplace Tools', 'Unlock advanced marketplace seller tools.', 900, true, 'advanced_marketplace_tools', 'advanced', null, false),
  ('ai_creator_tools', 'AI Creator Tools', 'Unlock AI creator tool access.', 1000, true, 'ai_creator_tools', 'advanced', null, false),
  ('premium_creator_studio', 'Premium Creator Studio', 'Unlock premium creator studio access.', 1500, true, 'premium_creator_studio', 'premium', null, false),
  ('advanced_community_tools', 'Advanced Community Tools', 'Unlock premium community tools.', 1800, true, 'advanced_community_tools', 'premium', null, false),
  ('exclusive_creator_features', 'Exclusive Creator Features', 'Unlock exclusive creator feature access.', 2000, true, 'exclusive_creator_features', 'premium', null, false),
  ('premium_marketplace_benefits', 'Premium Marketplace Benefits', 'Unlock premium marketplace benefits.', 2500, true, 'premium_marketplace_benefits', 'premium', null, false),
  ('diamond_verified', 'TRELQO DIAMOND VERIFIED', 'A permanent collectible platform badge. This badge is not identity verification.', 10000, true, 'diamond_verified', 'diamond', '/rewards/diamond-verified.svg', true)
on conflict (item_key) do nothing;

-- The previous catalog migration inserted these as disabled defaults. Enable
-- only untouched defaults so administrator-edited catalog rows are preserved.
update public.reward_catalog set enabled = true, category_key = 'starter', price = 50,
  name = 'Basic Profile Customization', description = 'Unlock an extra profile frame treatment.', updated_at = now()
where item_key = 'profile_frame' and not enabled and price = 200 and updated_at = created_at;

create or replace function public.get_my_reward_wallet_summary()
returns jsonb language plpgsql stable security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not public.is_active_user() then raise exception 'Active account required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'balance', coalesce((select balance from public.coin_wallets where user_id = uid), 0),
    'total_earned', coalesce((select total_earned from public.coin_wallets where user_id = uid), 0),
    'total_spent', coalesce(-(select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount < 0), 0),
    'earned_today', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount > 0 and t.created_at >= date_trunc('day', now())), 0),
    'earned_week', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount > 0 and t.created_at >= date_trunc('week', now())), 0),
    'earned_month', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount > 0 and t.created_at >= date_trunc('month', now())), 0),
    'total_posts', (select count(*) from public.posts p where p.owner = uid and p.media_type <> 'video'),
    'total_reels', (select count(*) from public.posts p where p.owner = uid and p.media_type = 'video')
  );
end;
$$;
revoke all on function public.get_my_reward_wallet_summary() from public, anon;
grant execute on function public.get_my_reward_wallet_summary() to authenticated;

create or replace function public.admin_rewards_overview()
returns jsonb language plpgsql stable security definer
set search_path = public, auth, pg_temp set row_security = off as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'users', (select count(*) from public.profiles where account_status = 'active'),
    'coins_in_circulation', (select coalesce(sum(balance), 0) from public.coin_wallets),
    'coins_earned', (select coalesce(sum(total_earned), 0) from public.coin_wallets),
    'coins_spent', (select coalesce(-sum(amount), 0) from public.coin_transactions where amount < 0),
    'available_rewards', (select count(*) from public.reward_catalog where enabled and archived_at is null),
    'features_unlocked', (select count(*) from public.reward_inventory),
    'total_purchases', (select count(*) from public.reward_purchase_history),
    'active_entitlements', (select count(*) from public.user_feature_entitlements where is_active and (expires_at is null or expires_at > now())),
    'daily_activity', (select coalesce(sum(amount), 0) from public.coin_transactions where created_at >= date_trunc('day', now())),
    'weekly_activity', (select coalesce(sum(amount), 0) from public.coin_transactions where created_at >= date_trunc('week', now())),
    'monthly_activity', (select coalesce(sum(amount), 0) from public.coin_transactions where created_at >= date_trunc('month', now())),
    'posts_published', (select count(*) from public.posts where media_type <> 'video'),
    'reels_published', (select count(*) from public.posts where media_type = 'video'),
    'coins_from_posts', (select coalesce(sum(amount), 0) from public.coin_transactions where reason = 'Published post' and amount > 0),
    'coins_from_reels', (select coalesce(sum(amount), 0) from public.coin_transactions where reason = 'Published reel' and amount > 0),
    'diamond_purchases', (select count(*) from public.reward_purchase_history where item_key = 'diamond_verified')
  );
end;
$$;
revoke all on function public.admin_rewards_overview() from public, anon;
grant execute on function public.admin_rewards_overview() to authenticated;

do $$
begin
  if exists(select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists(select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'coin_wallets') then alter publication supabase_realtime add table public.coin_wallets; end if;
    if not exists(select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'coin_transactions') then alter publication supabase_realtime add table public.coin_transactions; end if;
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
