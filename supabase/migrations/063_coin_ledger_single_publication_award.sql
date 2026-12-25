begin;

-- The immutable transaction ledger is authoritative. coin_wallets is retained
-- as the existing indexed cache and is synchronized atomically from the ledger.
alter table public.coin_wallets drop constraint if exists coin_wallets_balance_check;
alter table public.coin_transactions add column if not exists content_type text;
alter table public.coin_transactions add column if not exists content_id uuid;
alter table public.coin_transactions add column if not exists entry_type text not null default 'other';
alter table public.coin_transactions drop constraint if exists coin_transactions_content_type_check;
alter table public.coin_transactions add constraint coin_transactions_content_type_check
  check (content_type is null or content_type in ('post','reel'));
alter table public.coin_transactions drop constraint if exists coin_transactions_entry_type_check;
alter table public.coin_transactions add constraint coin_transactions_entry_type_check
  check (entry_type in ('other','publication_reward','publication_reversal','legacy_publication_duplicate'));
alter table public.coin_transactions drop constraint if exists coin_transactions_content_reward_unique;
alter table public.coin_transactions add constraint coin_transactions_content_reward_unique
  unique (user_id, content_type, content_id, entry_type);

-- Recover content identity from the existing idempotency keys and claim rows.
-- No historical transaction is changed in amount or deleted.
with identified as (
  select t.id, p.owner as user_id,
    case when p.media_type = 'video' then 'reel' else 'post' end as content_type,
    p.id as content_id
  from public.coin_transactions t
  join public.posts p on t.reference_key in ('post:' || p.id::text,
      'published-post:' || p.id::text, 'published-reel:' || p.id::text)
  where t.amount > 0 and t.reason in ('Published post','Published reel')
  union
  select t.id, p.owner,
    case when p.media_type = 'video' then 'reel' else 'post' end,
    p.id
  from public.coin_transactions t
  join public.publication_coin_rewards r on r.transaction_id = t.id
  join public.posts p on p.id = r.post_id
  where t.amount > 0
  union
  select t.id, p.owner,
    case when p.media_type = 'video' then 'reel' else 'post' end,
    p.id
  from public.coin_transactions t
  join public.published_content_coin_claims c on c.transaction_id = t.id
  join public.posts p on p.id = c.first_post_id
  where t.amount > 0
), ranked as (
  select id, user_id, content_type, content_id,
    row_number() over (partition by user_id, content_type, content_id order by id) as position
  from identified
)
update public.coin_transactions t set
  user_id = ranked.user_id,
  content_type = ranked.content_type,
  content_id = ranked.content_id,
  entry_type = case when ranked.position = 1 then 'publication_reward' else 'legacy_publication_duplicate' end
from ranked where t.id = ranked.id;

-- Publications are the only minting path. Preserve achievement/mission
-- progress, XP, and claim history, but stop non-publication coin issuance.
update public.reward_achievements set coin_reward = 0, updated_at = now() where coin_reward <> 0;
update public.reward_missions set coin_reward = 0, updated_at = now() where coin_reward <> 0;
alter table public.reward_achievements drop constraint if exists reward_achievements_coin_reward_disabled;
alter table public.reward_achievements add constraint reward_achievements_coin_reward_disabled check (coin_reward = 0);
alter table public.reward_missions drop constraint if exists reward_missions_coin_reward_disabled;
alter table public.reward_missions add constraint reward_missions_coin_reward_disabled check (coin_reward = 0);

create unique index if not exists coin_transactions_one_publication_reward
  on public.coin_transactions(user_id, content_type, content_id)
  where entry_type = 'publication_reward';
create unique index if not exists coin_transactions_one_publication_reversal
  on public.coin_transactions(user_id, content_type, content_id)
  where entry_type = 'publication_reversal';

create or replace function public.evaluate_reward_achievements(target_user uuid)
returns void language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare a record; activity_count bigint;
begin
  if target_user is null then return; end if;
  for a in select * from public.reward_achievements where active loop
    activity_count := case a.activity
      when 'post' then (select count(*) from public.posts p where p.owner = target_user and p.media_type <> 'video')
      when 'reel' then (select count(*) from public.posts p where p.owner = target_user and p.media_type = 'video')
      when 'comment' then (select count(*) from public.post_comments c where c.owner = target_user)
      when 'follower' then (select count(*) from public.follows f where f.followed = target_user)
      when 'like' then (select count(*) from public.post_likes l join public.posts p on p.id = l.post_id where p.owner = target_user)
      when 'streak' then coalesce((select rp.streak_days from public.reward_progress rp where rp.user_id = target_user), 0)
      else 0 end;
    if activity_count >= a.target_count then
      insert into public.user_reward_achievements(user_id, achievement_key) values(target_user, a.key) on conflict do nothing;
      if found then
        insert into public.reward_progress(user_id, xp) values(target_user, a.xp_reward)
          on conflict(user_id) do update set xp = public.reward_progress.xp + excluded.xp, updated_at = now();
      end if;
    end if;
  end loop;
end;
$$;
revoke all on function public.evaluate_reward_achievements(uuid) from public, anon, authenticated;

create or replace function public.sync_coin_wallet_from_ledger()
returns trigger language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare target_user uuid;
begin
  if tg_op = 'INSERT' then
    target_user := new.user_id;
    insert into public.coin_wallets(user_id) values (target_user) on conflict (user_id) do nothing;
  elsif tg_op = 'DELETE' then
    target_user := old.user_id;
  else
    target_user := new.user_id;
    if old.user_id is distinct from new.user_id then
      insert into public.coin_wallets(user_id) values (old.user_id) on conflict (user_id) do nothing;
    end if;
    insert into public.coin_wallets(user_id) values (new.user_id) on conflict (user_id) do nothing;
  end if;

  -- Lock before summing so concurrent writers serialize and each subsequent
  -- statement sees the preceding committed ledger transaction.
  perform 1 from public.coin_wallets where user_id = target_user for update;
  update public.coin_wallets w set
    balance = coalesce((select sum(t.amount)::integer from public.coin_transactions t where t.user_id = target_user), 0),
    total_earned = coalesce((select sum(t.amount)::integer from public.coin_transactions t where t.user_id = target_user and t.amount > 0), 0),
    updated_at = now()
  where w.user_id = target_user;

  if tg_op = 'UPDATE' and old.user_id is distinct from new.user_id then
    perform 1 from public.coin_wallets where user_id = old.user_id for update;
    update public.coin_wallets w set
      balance = coalesce((select sum(t.amount)::integer from public.coin_transactions t where t.user_id = old.user_id), 0),
      total_earned = coalesce((select sum(t.amount)::integer from public.coin_transactions t where t.user_id = old.user_id and t.amount > 0), 0),
      updated_at = now()
    where w.user_id = old.user_id;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.sync_coin_wallet_from_ledger() from public, anon, authenticated;
drop trigger if exists coin_transactions_sync_wallet on public.coin_transactions;
create trigger coin_transactions_sync_wallet
after insert or update or delete on public.coin_transactions
for each row execute function public.sync_coin_wallet_from_ledger();

create or replace function public.award_coins_for_published_content()
returns trigger language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare
  publication_type text;
begin
  if not exists(select 1 from public.profiles p where p.id = new.owner and p.account_status = 'active') then
    return new;
  end if;
  -- post_drafts are stored separately. A post row is created only after the
  -- upload and publish request have succeeded; blank failed content is ignored.
  if nullif(btrim(coalesce(new.content, '')), '') is null
     and nullif(btrim(coalesce(new.media_url, '')), '') is null
     and not exists(select 1 from unnest(coalesce(new.media_urls, '{}'::text[])) media where nullif(btrim(media), '') is not null) then
    return new;
  end if;
  publication_type := case when new.media_type = 'video' then 'reel' else 'post' end;
  insert into public.coin_transactions(user_id, amount, reason, reference_key, content_type, content_id, entry_type)
  values(new.owner, 5,
    case when publication_type = 'reel' then 'Published reel' else 'Published post' end,
    'publication:' || publication_type || ':' || new.id::text,
    publication_type, new.id, 'publication_reward')
  on conflict (user_id, content_type, content_id) where entry_type = 'publication_reward' do nothing;
  return new;
end;
$$;
revoke all on function public.award_coins_for_published_content() from public, anon, authenticated;
drop trigger if exists posts_qualifying_reward on public.posts;
drop trigger if exists posts_published_content_coin_reward on public.posts;
create trigger posts_published_content_coin_reward
after insert on public.posts for each row execute function public.award_coins_for_published_content();

create or replace function public.reverse_deleted_publication_reward()
returns trigger language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare publication_type text;
begin
  select t.content_type into publication_type from public.coin_transactions t
    where t.user_id = old.owner and t.content_id = old.id and t.entry_type = 'publication_reward'
    order by t.created_at limit 1;
  if publication_type is null then
    return old;
  end if;
  insert into public.coin_transactions(user_id, amount, reason, reference_key, content_type, content_id, entry_type)
  values(old.owner, -5,
    case when publication_type = 'reel' then 'Deleted published reel reversal' else 'Deleted published post reversal' end,
    'publication-reversal:' || publication_type || ':' || old.id::text,
    publication_type, old.id, 'publication_reversal')
  on conflict (user_id, content_type, content_id) where entry_type = 'publication_reversal' do nothing;
  return old;
end;
$$;
revoke all on function public.reverse_deleted_publication_reward() from public, anon, authenticated;
drop trigger if exists posts_deleted_publication_coin_reversal on public.posts;
create trigger posts_deleted_publication_coin_reversal
after delete on public.posts for each row execute function public.reverse_deleted_publication_reward();

-- The report is read-only. It compares the existing cache with the ledger and
-- does not change any existing balances.
create or replace function public.admin_reward_balance_reconciliation()
returns table(user_id uuid, username text, display_name text, current_balance bigint,
  correct_balance bigint, difference bigint, ledger_balance bigint, total_earned bigint, total_spent bigint,
  total_posts bigint, total_reels bigint)
language plpgsql stable security definer
set search_path = public, auth, pg_temp set row_security = off as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return query
  select p.id, p.username::text, p.name::text,
    coalesce(w.balance, 0)::bigint,
    (coalesce((select sum(tx.amount) from public.coin_transactions tx where tx.user_id = p.id
      and tx.entry_type not in ('publication_reward','publication_reversal','legacy_publication_duplicate')
      and tx.reason not in ('Published post','Published reel','Daily qualifying post',
        'Achievement: First Post Published','Achievement: First Reel Uploaded')), 0)
      + 5 * (select count(*) from public.posts post where post.owner = p.id and post.media_type <> 'video')
      + 5 * (select count(*) from public.posts reel where reel.owner = p.id and reel.media_type = 'video'))::bigint,
    ((coalesce((select sum(tx.amount) from public.coin_transactions tx where tx.user_id = p.id
      and tx.entry_type not in ('publication_reward','publication_reversal','legacy_publication_duplicate')
      and tx.reason not in ('Published post','Published reel','Daily qualifying post',
        'Achievement: First Post Published','Achievement: First Reel Uploaded')), 0)
      + 5 * (select count(*) from public.posts post where post.owner = p.id and post.media_type <> 'video')
      + 5 * (select count(*) from public.posts reel where reel.owner = p.id and reel.media_type = 'video'))
      - coalesce(w.balance, 0))::bigint,
    coalesce(sum(t.amount), 0)::bigint,
    coalesce(sum(t.amount) filter (where t.amount > 0), 0)::bigint,
    coalesce(-sum(t.amount) filter (where t.amount < 0), 0)::bigint,
    (select count(*) from public.posts post where post.owner = p.id and post.media_type <> 'video'),
    (select count(*) from public.posts reel where reel.owner = p.id and reel.media_type = 'video')
  from public.profiles p
  left join public.coin_wallets w on w.user_id = p.id
  left join public.coin_transactions t on t.user_id = p.id
  where p.account_status = 'active'
  group by p.id, p.username, p.name, w.balance
  order by abs(coalesce(sum(t.amount), 0) - coalesce(w.balance, 0)) desc, p.id;
end;
$$;
revoke all on function public.admin_reward_balance_reconciliation() from public, anon;
grant execute on function public.admin_reward_balance_reconciliation() to authenticated;

create or replace function public.get_my_reward_wallet_summary()
returns jsonb language plpgsql stable security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not public.is_active_user() then
    raise exception 'Active account required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'balance', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid), 0),
    'total_earned', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount > 0), 0),
    'total_spent', coalesce(-(select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount < 0), 0),
    'earned_today', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount > 0 and t.created_at >= date_trunc('day', now())), 0),
    'earned_week', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount > 0 and t.created_at >= date_trunc('week', now())), 0),
    'earned_month', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount > 0 and t.created_at >= date_trunc('month', now())), 0),
    'total_posts', (select count(*) from public.posts p where p.owner = uid and p.media_type <> 'video'),
    'total_reels', (select count(*) from public.posts p where p.owner = uid and p.media_type = 'video'),
    'coins_from_posts', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.entry_type = 'publication_reward' and t.content_type = 'post'), 0),
    'coins_from_reels', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.entry_type = 'publication_reward' and t.content_type = 'reel'), 0),
    'other_coins_earned', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount > 0 and t.entry_type not in ('publication_reward','legacy_publication_duplicate')), 0)
  );
end;
$$;
revoke all on function public.get_my_reward_wallet_summary() from public, anon;
grant execute on function public.get_my_reward_wallet_summary() to authenticated;

-- Every remaining reward writer records the transaction and lets the ledger
-- trigger update the existing wallet cache. No function applies a balance delta.
create or replace function public.claim_reward_mission(target_mission uuid)
returns jsonb language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare uid uuid := auth.uid(); m public.reward_missions%rowtype; period date; activity_count integer; new_balance bigint;
begin
  if uid is null or not public.is_active_user() then raise exception 'Active account required' using errcode = '42501'; end if;
  select * into m from public.reward_missions where id = target_mission and active for share;
  if not found then raise exception 'Mission unavailable'; end if;
  period := case when m.cadence = 'daily' then current_date else date_trunc('week', current_date)::date end;
  if m.activity = 'post' then
    select count(*) into activity_count from public.posts where owner = uid and created_at::date >= period;
  elsif m.activity = 'comment' then
    select count(*) into activity_count from public.post_comments where owner = uid and created_at::date >= period;
  else raise exception 'This mission activity cannot be claimed automatically'; end if;
  if activity_count < m.target_count then raise exception 'Mission target has not been reached'; end if;
  insert into public.reward_mission_claims(user_id, mission_id, period_start) values(uid, m.id, period) on conflict do nothing;
  if not found then raise exception 'Mission already claimed for this period'; end if;
  select coalesce(sum(amount), 0) into new_balance from public.coin_transactions where user_id = uid;
  insert into public.reward_progress(user_id, xp) values(uid, m.xp_reward)
    on conflict(user_id) do update set xp = public.reward_progress.xp + excluded.xp, updated_at = now();
  return jsonb_build_object('balance', new_balance, 'xp_awarded', m.xp_reward);
end;
$$;
revoke all on function public.claim_reward_mission(uuid) from public, anon;
grant execute on function public.claim_reward_mission(uuid) to authenticated;

create or replace function public.claim_daily_reward_streak()
returns jsonb language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare uid uuid := auth.uid(); today date := current_date; prior date; days_now integer; award integer; bal bigint;
begin
  if uid is null or not public.is_active_user() then raise exception 'Active account required' using errcode = '42501'; end if;
  insert into public.reward_progress(user_id) values(uid) on conflict do nothing;
  select last_claimed_on, streak_days into prior, days_now from public.reward_progress where user_id = uid for update;
  if prior = today then raise exception 'Daily streak already claimed'; end if;
  days_now := case when prior = today - 1 then coalesce(days_now, 0) + 1 else 1 end;
  award := 0;
  update public.reward_progress set streak_days = days_now, last_claimed_on = today, updated_at = now() where user_id = uid;
  insert into public.reward_progress(user_id, xp) values(uid, 5)
    on conflict(user_id) do update set xp = public.reward_progress.xp + 5, updated_at = now();
  perform public.evaluate_reward_achievements(uid);
  insert into public.notifications(user_id, actor_id, kind, title, body, target_type, target_id)
  values(uid, uid, 'system', 'Daily streak recorded', 'Your daily activity streak was updated.', 'rewards', uid::text);
  select coalesce(sum(amount), 0) into bal from public.coin_transactions where user_id = uid;
  return jsonb_build_object('streak_days', days_now, 'coins', award, 'balance', bal);
end;
$$;
revoke all on function public.claim_daily_reward_streak() from public, anon;
grant execute on function public.claim_daily_reward_streak() to authenticated;

create or replace function public.admin_adjust_reward_wallet(target_user uuid, delta integer, adjustment_reason text)
returns integer language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare bal bigint;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  raise exception 'Manual coin adjustments are disabled. Publication transactions are the only coin awards.';
end;
$$;
revoke all on function public.admin_adjust_reward_wallet(uuid, integer, text) from public, anon;
grant execute on function public.admin_adjust_reward_wallet(uuid, integer, text) to authenticated;

-- The existing catalog purchase RPC still owns entitlement creation. Its
-- balance check now uses the ledger and the deduction transaction syncs cache.
create or replace function public.purchase_reward(item text, request_id uuid)
returns integer language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare
  uid uuid := auth.uid(); v_request_id uuid := request_id; reward_row public.reward_catalog%rowtype;
  next_balance bigint; current_balance bigint; owned_count integer; sold_count integer; expires timestamptz;
  purchase_id uuid := gen_random_uuid(); transaction_uuid uuid;
begin
  if uid is null or not public.is_active_user() then raise exception 'Active account required' using errcode = '42501'; end if;
  if v_request_id is null then raise exception 'Purchase request ID is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text || v_request_id::text, 0));
  if exists(select 1 from public.reward_purchase_history h where h.user_id = uid and h.request_id = v_request_id) then
    select coalesce(sum(amount), 0) into current_balance from public.coin_transactions where user_id = uid;
    return current_balance::integer;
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
  perform 1 from public.coin_wallets where user_id = uid for update;
  select coalesce(sum(amount), 0) into current_balance from public.coin_transactions where user_id = uid;
  if current_balance < reward_row.price then
    raise exception 'Not enough coins. You need % more coins.', greatest(reward_row.price - current_balance, 0);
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
  insert into public.coin_transactions(user_id, amount, reason, reference_key, entry_type)
  values(uid, -reward_row.price, 'Reward store purchase: ' || reward_row.name,
    'purchase:' || item || ':' || purchase_id::text, 'other') returning id into transaction_uuid;
  select coalesce(sum(amount), 0) into next_balance from public.coin_transactions where user_id = uid;
  insert into public.reward_purchase_history(id, user_id, item_key, request_id, purchase_price, transaction_id, expires_at)
  values(purchase_id, uid, item, v_request_id, reward_row.price, transaction_uuid, expires);
  if item = 'diamond_verified' then
    perform set_config('trelqo.allow_reward_badge_update', 'on', true);
    update public.profiles set reward_badge = 'diamond' where id = uid;
    perform set_config('trelqo.allow_reward_badge_update', 'off', true);
  end if;
  insert into public.reward_admin_audit(admin_id, action, target, details)
  values(uid, 'reward_purchased', item, jsonb_build_object('user_id', uid, 'price', reward_row.price, 'feature_key', reward_row.feature_key));
  return next_balance::integer;
end;
$$;
revoke all on function public.purchase_reward(text, uuid) from public, anon;
grant execute on function public.purchase_reward(text, uuid) to authenticated;

-- Admin list and read-only reconciliation fields use exactly the same ledger
-- aggregate as the user wallet. Existing recent-transaction query remains live.
create or replace function public.admin_rewards_ledger_users(
  search_text text default '', sort_key text default 'balance_desc', page_size integer default 50, page_offset integer default 0)
returns table(user_id uuid, username text, display_name text, email text, avatar_url text,
  balance bigint, cached_balance bigint, correct_balance bigint, difference bigint, total_earned bigint, total_spent bigint,
  total_posts bigint, total_reels bigint, achievement_count bigint, feature_count bigint, created_at timestamptz)
language plpgsql stable security definer
set search_path = public, auth, pg_temp set row_security = off as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  if sort_key not in ('balance_desc','balance_asc','earned_desc','recent') then raise exception 'Unsupported sort'; end if;
  return query
  select p.id, p.username::text, p.name::text, u.email, p.avatar_url,
    coalesce(sum(t.amount), 0)::bigint, coalesce(w.balance, 0)::bigint,
    (coalesce((select sum(tx.amount) from public.coin_transactions tx where tx.user_id = p.id
      and tx.entry_type not in ('publication_reward','publication_reversal','legacy_publication_duplicate')
      and tx.reason not in ('Published post','Published reel','Daily qualifying post',
        'Achievement: First Post Published','Achievement: First Reel Uploaded')), 0)
      + 5 * (select count(*) from public.posts post where post.owner = p.id and post.media_type <> 'video')
      + 5 * (select count(*) from public.posts reel where reel.owner = p.id and reel.media_type = 'video'))::bigint,
    ((coalesce((select sum(tx.amount) from public.coin_transactions tx where tx.user_id = p.id
      and tx.entry_type not in ('publication_reward','publication_reversal','legacy_publication_duplicate')
      and tx.reason not in ('Published post','Published reel','Daily qualifying post',
        'Achievement: First Post Published','Achievement: First Reel Uploaded')), 0)
      + 5 * (select count(*) from public.posts post where post.owner = p.id and post.media_type <> 'video')
      + 5 * (select count(*) from public.posts reel where reel.owner = p.id and reel.media_type = 'video'))
      - coalesce(w.balance, 0))::bigint,
    coalesce(sum(t.amount) filter (where t.amount > 0), 0)::bigint,
    coalesce(-sum(t.amount) filter (where t.amount < 0), 0)::bigint,
    (select count(*) from public.posts post where post.owner = p.id and post.media_type <> 'video'),
    (select count(*) from public.posts reel where reel.owner = p.id and reel.media_type = 'video'),
    (select count(*) from public.user_reward_achievements a where a.user_id = p.id),
    (select count(*) from public.reward_inventory i where i.user_id = p.id), p.created_at
  from public.profiles p join auth.users u on u.id = p.id
  left join public.coin_wallets w on w.user_id = p.id
  left join public.coin_transactions t on t.user_id = p.id
  where p.account_status = 'active' and (coalesce(search_text, '') = '' or p.username ilike '%' || search_text || '%'
    or p.name ilike '%' || search_text || '%' or u.email ilike '%' || search_text || '%')
  group by p.id, p.username, p.name, u.email, p.avatar_url, w.balance, p.created_at
  order by case when sort_key = 'balance_desc' then coalesce(sum(t.amount), 0) end desc,
    case when sort_key = 'balance_asc' then coalesce(sum(t.amount), 0) end asc,
    case when sort_key = 'earned_desc' then coalesce(sum(t.amount) filter (where t.amount > 0), 0) end desc,
    case when sort_key = 'recent' then extract(epoch from p.created_at) end desc, p.id
  limit greatest(1, least(page_size, 100)) offset greatest(page_offset, 0);
end;
$$;
revoke all on function public.admin_rewards_ledger_users(text, text, integer, integer) from public, anon;
grant execute on function public.admin_rewards_ledger_users(text, text, integer, integer) to authenticated;

create or replace function public.get_reward_balance_leaderboard(page_size integer default 50, page_offset integer default 0)
returns table(user_id uuid, username text, display_name text, avatar_url text, balance integer,
  total_earned integer, feature_count bigint, achievement_count bigint, rank bigint)
language plpgsql stable security definer
set search_path = public, auth, pg_temp set row_security = off as $$
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required' using errcode = '42501'; end if;
  return query
  select p.id, p.username::text, p.name::text, p.avatar_url,
    coalesce((select sum(t.amount)::integer from public.coin_transactions t where t.user_id = p.id), 0),
    coalesce((select sum(t.amount)::integer from public.coin_transactions t where t.user_id = p.id and t.amount > 0), 0),
    (select count(*) from public.reward_inventory i where i.user_id = p.id),
    (select count(*) from public.user_reward_achievements a where a.user_id = p.id),
    row_number() over(order by coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = p.id), 0) desc,
      coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = p.id and t.amount > 0), 0) desc, p.id)
  from public.profiles p where p.account_status = 'active'
  order by coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = p.id), 0) desc,
    coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = p.id and t.amount > 0), 0) desc, p.id
  limit greatest(1, least(page_size, 100)) offset greatest(page_offset, 0);
end;
$$;
revoke all on function public.get_reward_balance_leaderboard(integer, integer) from public, anon;
grant execute on function public.get_reward_balance_leaderboard(integer, integer) to authenticated;

create or replace function public.admin_rewards_overview()
returns jsonb language plpgsql stable security definer
set search_path = public, auth, pg_temp set row_security = off as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'users', (select count(*) from public.profiles where account_status = 'active'),
    'coins_in_circulation', (select coalesce(sum(w.net), 0) from (select sum(t.amount) net from public.coin_transactions t group by t.user_id) w),
    'coins_earned', (select coalesce(sum(amount), 0) from public.coin_transactions where amount > 0),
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
    'coins_from_posts', (select coalesce(sum(amount), 0) from public.coin_transactions where entry_type = 'publication_reward' and content_type = 'post'),
    'coins_from_reels', (select coalesce(sum(amount), 0) from public.coin_transactions where entry_type = 'publication_reward' and content_type = 'reel'),
    'diamond_purchases', (select count(*) from public.reward_purchase_history where item_key = 'diamond_verified'));
end;
$$;
revoke all on function public.admin_rewards_overview() from public, anon;
grant execute on function public.admin_rewards_overview() to authenticated;

do $$
begin
  if exists(select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists(select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'coin_transactions') then
      alter publication supabase_realtime add table public.coin_transactions;
    end if;
    if not exists(select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'coin_wallets') then
      alter publication supabase_realtime add table public.coin_wallets;
    end if;
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
