begin;

-- Extend the existing catalog and inventory without replacing wallet history.
create table if not exists public.reward_categories (
  category_key text primary key check (category_key ~ '^[a-z][a-z0-9_]{1,63}$'),
  name text not null check (char_length(trim(name)) between 1 and 80),
  description text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.reward_categories enable row level security;
drop policy if exists reward_categories_read on public.reward_categories;
create policy reward_categories_read on public.reward_categories for select to authenticated using (active or public.is_admin());
revoke insert, update, delete on public.reward_categories from public, anon, authenticated;
grant select on public.reward_categories to authenticated;

insert into public.reward_categories(category_key,name,description) values
 ('profile','Profile','Profile appearance and identity'),
 ('creator','Creator','Tools for creators'),
 ('social','Social','Community and collaboration tools'),
 ('messaging','Messaging','Conversation personalization'),
 ('marketplace','Marketplace','Seller and listing tools'),
 ('ai','AI','AI assisted creator tools'),
 ('exclusive','Exclusive','Limited and seasonal rewards')
on conflict (category_key) do nothing;

alter table public.reward_catalog
  add column if not exists category_key text,
  add column if not exists icon_url text,
  add column if not exists featured boolean not null default false,
  add column if not exists available_from timestamptz,
  add column if not exists available_until timestamptz,
  add column if not exists max_supply integer,
  add column if not exists per_user_limit integer not null default 1,
  add column if not exists duration_days integer,
  add column if not exists archived_at timestamptz;
update public.reward_catalog set category_key = case
 when feature_key in ('chat_theme','reaction_pack') then 'messaging'
 when feature_key in ('profile_frame','animated_border','neon_username','profile_banner','profile_decoration') then 'profile'
 else 'exclusive' end where category_key is null;
alter table public.reward_catalog alter column category_key set default 'profile';
alter table public.reward_catalog alter column category_key set not null;
alter table public.reward_catalog drop constraint if exists reward_catalog_category_key_fkey;
alter table public.reward_catalog add constraint reward_catalog_category_key_fkey foreign key(category_key) references public.reward_categories(category_key);
alter table public.reward_catalog drop constraint if exists reward_catalog_limits_check;
alter table public.reward_catalog add constraint reward_catalog_limits_check check (per_user_limit > 0 and (max_supply is null or max_supply > 0) and (duration_days is null or duration_days > 0) and (available_until is null or available_from is null or available_until > available_from));
create index if not exists reward_catalog_store_idx on public.reward_catalog(category_key,featured desc,price) where enabled and archived_at is null;
create index if not exists reward_catalog_availability_idx on public.reward_catalog(available_from,available_until) where enabled and archived_at is null;

alter table public.reward_inventory
  add column if not exists purchase_price integer not null default 0,
  add column if not exists expires_at timestamptz,
  add column if not exists is_active boolean not null default true,
  add column if not exists use_count bigint not null default 0;
alter table public.reward_inventory drop constraint if exists reward_inventory_use_count_check;
alter table public.reward_inventory add constraint reward_inventory_use_count_check check (purchase_price >= 0 and use_count >= 0);

create table if not exists public.user_feature_entitlements (
  user_id uuid not null references public.profiles(id) on delete cascade,
  feature_key text not null,
  item_key text not null references public.reward_catalog(item_key),
  is_active boolean not null default true,
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key(user_id,feature_key,item_key)
);
create index if not exists user_feature_entitlements_lookup_idx on public.user_feature_entitlements(user_id,feature_key) where is_active;
alter table public.user_feature_entitlements enable row level security;
drop policy if exists feature_entitlements_owner_read on public.user_feature_entitlements;
create policy feature_entitlements_owner_read on public.user_feature_entitlements for select to authenticated using(user_id=auth.uid() or public.is_admin());
revoke insert,update,delete on public.user_feature_entitlements from public,anon,authenticated;
grant select on public.user_feature_entitlements to authenticated;

create table if not exists public.reward_purchase_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  item_key text not null references public.reward_catalog(item_key),
  request_id uuid not null default gen_random_uuid(),
  purchase_price integer not null check(purchase_price>0),
  transaction_id uuid references public.coin_transactions(id),
  purchased_at timestamptz not null default now(),
  expires_at timestamptz,
  unique(user_id,request_id),
  unique(transaction_id)
);
create index if not exists reward_purchase_user_time_idx on public.reward_purchase_history(user_id,purchased_at desc);
create index if not exists reward_purchase_item_time_idx on public.reward_purchase_history(item_key,purchased_at desc);
alter table public.reward_purchase_history enable row level security;
drop policy if exists reward_purchase_history_owner_read on public.reward_purchase_history;
create policy reward_purchase_history_owner_read on public.reward_purchase_history for select to authenticated using(user_id=auth.uid() or public.is_admin());
revoke insert,update,delete on public.reward_purchase_history from public,anon,authenticated;
grant select on public.reward_purchase_history to authenticated;
insert into public.reward_purchase_history(user_id,item_key,purchase_price,purchased_at)
 select i.user_id,i.item_key,greatest(i.purchase_price,coalesce(c.price,1)),i.purchased_at
 from public.reward_inventory i left join public.reward_catalog c using(item_key)
 where not exists(select 1 from public.reward_purchase_history h where h.user_id=i.user_id and h.item_key=i.item_key)
on conflict do nothing;

create or replace function public.has_feature(target_user uuid, requested_feature text)
returns boolean language sql stable security definer set search_path=public,auth,pg_temp set row_security=off as $$
 select auth.uid() is not null and (target_user=auth.uid() or public.is_admin())
   and exists(select 1 from public.user_feature_entitlements e where e.user_id=target_user and e.feature_key=requested_feature and e.is_active and (e.expires_at is null or e.expires_at>now()))
$$;
revoke all on function public.has_feature(uuid,text) from public,anon;
grant execute on function public.has_feature(uuid,text) to authenticated;

create or replace function public.purchase_reward(item text,request_id uuid)
returns integer language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
declare uid uuid:=auth.uid(); v_request_id uuid:=request_id; reward_row public.reward_catalog%rowtype; next_balance integer; owned_count integer; sold_count integer; expires timestamptz; purchase_id uuid:=gen_random_uuid(); transaction_uuid uuid;
begin
 if uid is null or not public.is_active_user() then raise exception 'Active account required' using errcode='42501'; end if;
 if v_request_id is null then raise exception 'Purchase request ID is required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text||v_request_id::text,0));
 if exists(select 1 from public.reward_purchase_history h where h.user_id=uid and h.request_id=v_request_id) then return coalesce((select balance from public.coin_wallets where user_id=uid),0); end if;
 select * into reward_row from public.reward_catalog where item_key=item for update;
 if not found or not reward_row.enabled or reward_row.archived_at is not null then raise exception 'This reward is unavailable'; end if;
 if reward_row.available_from is not null and reward_row.available_from>now() then raise exception 'This reward is not available yet'; end if;
 if reward_row.available_until is not null and reward_row.available_until<=now() then raise exception 'This reward is no longer available'; end if;
 select count(*) into owned_count from public.reward_purchase_history where user_id=uid and item_key=item;
 if owned_count>=reward_row.per_user_limit then raise exception 'Purchase limit reached'; end if;
 if reward_row.max_supply is not null then
   select count(*) into sold_count from public.reward_purchase_history where item_key=item;
   if sold_count>=reward_row.max_supply then raise exception 'This reward is sold out'; end if;
 end if;
 insert into public.coin_wallets(user_id) values(uid) on conflict(user_id) do nothing;
 update public.coin_wallets set balance=balance-reward_row.price,updated_at=now() where user_id=uid and balance>=reward_row.price returning balance into next_balance;
 if next_balance is null then raise exception 'Not enough coins. You need % more coins.',greatest(reward_row.price-coalesce((select balance from public.coin_wallets where user_id=uid),0),0); end if;
 expires:=case when reward_row.duration_days is null then null else now()+make_interval(days=>reward_row.duration_days) end;
 insert into public.reward_inventory(user_id,item_key,purchase_price,expires_at,is_active) values(uid,item,reward_row.price,expires,true)
 on conflict(user_id,item_key) do update set purchased_at=now(),purchase_price=excluded.purchase_price,expires_at=excluded.expires_at,is_active=true;
 insert into public.user_feature_entitlements(user_id,feature_key,item_key,expires_at) values(uid,reward_row.feature_key,item,expires)
   on conflict(user_id,feature_key,item_key) do update set is_active=true,starts_at=now(),expires_at=excluded.expires_at,updated_at=now();
 insert into public.coin_transactions(user_id,amount,reason,reference_key) values(uid,-reward_row.price,'Reward store purchase: '||reward_row.name,'purchase:'||item||':'||purchase_id::text) returning id into transaction_uuid;
 insert into public.reward_purchase_history(id,user_id,item_key,request_id,purchase_price,transaction_id,expires_at) values(purchase_id,uid,item,v_request_id,reward_row.price,transaction_uuid,expires);
 insert into public.reward_admin_audit(admin_id,action,target,details) values(uid,'reward_purchased',item,jsonb_build_object('user_id',uid,'price',reward_row.price,'feature_key',reward_row.feature_key));
 return next_balance;
end $$;
create or replace function public.purchase_reward(item text)
returns integer language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
begin return public.purchase_reward(item,gen_random_uuid()); end $$;
revoke all on function public.purchase_reward(text,uuid) from public,anon;
grant execute on function public.purchase_reward(text,uuid) to authenticated;
revoke all on function public.purchase_reward(text) from public,anon;
grant execute on function public.purchase_reward(text) to authenticated;

create or replace function public.set_reward_feature_active(item text, active_now boolean)
returns void language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not public.is_active_user() then raise exception 'Active account required' using errcode='42501'; end if;
 update public.reward_inventory set is_active=active_now where user_id=uid and item_key=item and (expires_at is null or expires_at>now());
 if not found then raise exception 'An active owned reward is required'; end if;
 update public.user_feature_entitlements set is_active=active_now,updated_at=now() where user_id=uid and item_key=item and (expires_at is null or expires_at>now());
end $$;
revoke all on function public.set_reward_feature_active(text,boolean) from public,anon;
grant execute on function public.set_reward_feature_active(text,boolean) to authenticated;

create or replace function public.admin_save_reward_full(
 item text,reward_name text,reward_description text,reward_price integer,reward_feature text,is_enabled boolean,
 reward_category text,reward_icon text,is_featured boolean,reward_from timestamptz,reward_until timestamptz,
 reward_max_supply integer,reward_user_limit integer,reward_duration_days integer
) returns void language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 if item !~ '^[a-z][a-z0-9_]{2,63}$' or reward_price<1 or char_length(trim(reward_name)) not between 1 and 100 or trim(coalesce(reward_feature,''))='' then raise exception 'Invalid reward configuration'; end if;
 if reward_user_limit<1 or (reward_max_supply is not null and reward_max_supply<1) or (reward_duration_days is not null and reward_duration_days<1) then raise exception 'Purchase limits and duration must be positive'; end if;
 if not exists(select 1 from public.reward_categories where category_key=reward_category) then raise exception 'Choose a valid reward category'; end if;
 insert into public.reward_catalog(item_key,name,description,price,feature_key,enabled,category_key,icon_url,featured,available_from,available_until,max_supply,per_user_limit,duration_days,archived_at)
 values(item,trim(reward_name),coalesce(reward_description,''),reward_price,trim(reward_feature),is_enabled,reward_category,nullif(trim(coalesce(reward_icon,'')),''),is_featured,reward_from,reward_until,reward_max_supply,reward_user_limit,reward_duration_days,null)
 on conflict(item_key) do update set name=excluded.name,description=excluded.description,price=excluded.price,feature_key=excluded.feature_key,enabled=excluded.enabled,category_key=excluded.category_key,icon_url=excluded.icon_url,featured=excluded.featured,available_from=excluded.available_from,available_until=excluded.available_until,max_supply=excluded.max_supply,per_user_limit=excluded.per_user_limit,duration_days=excluded.duration_days,archived_at=null,updated_at=now();
 insert into public.reward_admin_audit(admin_id,action,target,details) values(auth.uid(),'reward_saved',item,jsonb_build_object('enabled',is_enabled,'price',reward_price,'category',reward_category));
end $$;
revoke all on function public.admin_save_reward_full(text,text,text,integer,text,boolean,text,text,boolean,timestamptz,timestamptz,integer,integer,integer) from public,anon;
grant execute on function public.admin_save_reward_full(text,text,text,integer,text,boolean,text,text,boolean,timestamptz,timestamptz,integer,integer,integer) to authenticated;

create or replace function public.admin_save_reward_category(category text,category_name text,category_description text,is_active boolean)
returns void language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 if category !~ '^[a-z][a-z0-9_]{1,63}$' or char_length(trim(category_name)) not between 1 and 80 then raise exception 'Invalid category'; end if;
 insert into public.reward_categories(category_key,name,description,active) values(category,trim(category_name),coalesce(category_description,''),is_active)
 on conflict(category_key) do update set name=excluded.name,description=excluded.description,active=excluded.active,updated_at=now();
 insert into public.reward_admin_audit(admin_id,action,target,details) values(auth.uid(),'category_saved',category,jsonb_build_object('active',is_active));
end $$;
revoke all on function public.admin_save_reward_category(text,text,text,boolean) from public,anon;
grant execute on function public.admin_save_reward_category(text,text,text,boolean) to authenticated;

create or replace function public.admin_archive_reward(item text)
returns void language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 update public.reward_catalog set enabled=false,archived_at=now(),updated_at=now() where item_key=item;
 if not found then raise exception 'Reward not found'; end if;
 insert into public.reward_admin_audit(admin_id,action,target) values(auth.uid(),'reward_archived',item);
end $$;
revoke all on function public.admin_archive_reward(text) from public,anon;
grant execute on function public.admin_archive_reward(text) to authenticated;

create or replace function public.admin_rewards_overview()
returns jsonb language plpgsql stable security definer set search_path=public,auth,pg_temp set row_security=off as $$
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 return jsonb_build_object(
  'users',(select count(*) from public.profiles where account_status='active'),
  'coins_in_circulation',(select coalesce(sum(balance),0) from public.coin_wallets),
  'coins_earned',(select coalesce(sum(total_earned),0) from public.coin_wallets),
  'coins_spent',(select coalesce(-sum(amount),0) from public.coin_transactions where amount<0),
  'available_rewards',(select count(*) from public.reward_catalog where enabled and archived_at is null),
  'features_unlocked',(select count(*) from public.reward_inventory),
  'total_purchases',(select count(*) from public.reward_purchase_history),
  'active_entitlements',(select count(*) from public.user_feature_entitlements where is_active and (expires_at is null or expires_at>now())),
  'daily_activity',(select coalesce(sum(amount),0) from public.coin_transactions where created_at>=date_trunc('day',now())),
  'weekly_activity',(select coalesce(sum(amount),0) from public.coin_transactions where created_at>=date_trunc('week',now())),
  'monthly_activity',(select coalesce(sum(amount),0) from public.coin_transactions where created_at>=date_trunc('month',now())));
end $$;
revoke all on function public.admin_rewards_overview() from public,anon;
grant execute on function public.admin_rewards_overview() to authenticated;

create or replace function public.admin_rewards_users(search_text text default '',sort_key text default 'balance_desc',page_size integer default 50,page_offset integer default 0)
returns table(user_id uuid,username text,display_name text,email text,avatar_url text,balance integer,total_earned integer,total_spent bigint,achievement_count bigint,feature_count bigint,created_at timestamptz)
language plpgsql stable security definer set search_path=public,auth,pg_temp set row_security=off as $$
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 if sort_key not in ('balance_desc','balance_asc','earned_desc','recent') then raise exception 'Unsupported sort'; end if;
 return query select p.id,p.username::text,p.name::text,u.email,p.avatar_url,coalesce(w.balance,0),coalesce(w.total_earned,0),coalesce((select -sum(t.amount) from public.coin_transactions t where t.user_id=p.id and t.amount<0),0),
  (select count(*) from public.user_reward_achievements a where a.user_id=p.id),(select count(*) from public.reward_inventory i where i.user_id=p.id),p.created_at
 from public.profiles p join auth.users u on u.id=p.id left join public.coin_wallets w on w.user_id=p.id
 where p.account_status='active' and (coalesce(search_text,'')='' or p.username ilike '%'||search_text||'%' or p.name ilike '%'||search_text||'%' or u.email ilike '%'||search_text||'%')
 order by case when sort_key='balance_desc' then coalesce(w.balance,0) end desc,case when sort_key='balance_asc' then coalesce(w.balance,0) end asc,case when sort_key='earned_desc' then coalesce(w.total_earned,0) end desc,case when sort_key='recent' then extract(epoch from p.created_at) end desc,p.id
 limit greatest(1,least(page_size,100)) offset greatest(page_offset,0);
end $$;
revoke all on function public.admin_rewards_users(text,text,integer,integer) from public,anon;
grant execute on function public.admin_rewards_users(text,text,integer,integer) to authenticated;

create or replace function public.admin_reward_user_detail(target_user uuid)
returns jsonb language plpgsql stable security definer set search_path=public,auth,pg_temp set row_security=off as $$
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 return jsonb_build_object('wallet',(select to_jsonb(w) from public.coin_wallets w where w.user_id=target_user),
  'progress',(select to_jsonb(rp) from public.reward_progress rp where rp.user_id=target_user),
  'mission_claims',coalesce((select jsonb_agg(jsonb_build_object('title',m.title,'claimed_at',c.claimed_at,'coins',m.coin_reward,'xp',m.xp_reward) order by c.claimed_at desc) from public.reward_mission_claims c join public.reward_missions m on m.id=c.mission_id where c.user_id=target_user),'[]'::jsonb),
  'transactions',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc) from (select * from public.coin_transactions where user_id=target_user order by created_at desc limit 100) t),'[]'::jsonb),
  'purchase_history',coalesce((select jsonb_agg(jsonb_build_object('item_key',h.item_key,'name',c.name,'price',h.purchase_price,'purchased_at',h.purchased_at,'expires_at',h.expires_at) order by h.purchased_at desc) from public.reward_purchase_history h join public.reward_catalog c using(item_key) where h.user_id=target_user),'[]'::jsonb),
  'achievements',coalesce((select jsonb_agg(jsonb_build_object('key',a.key,'title',a.title,'unlocked_at',ua.unlocked_at,'coins',a.coin_reward,'xp',a.xp_reward) order by ua.unlocked_at desc) from public.user_reward_achievements ua join public.reward_achievements a on a.key=ua.achievement_key where ua.user_id=target_user),'[]'::jsonb),
  'features',coalesce((select jsonb_agg(jsonb_build_object('item_key',i.item_key,'name',c.name,'feature_key',c.feature_key,'purchased_at',i.purchased_at,'purchase_price',i.purchase_price,'is_active',i.is_active,'expires_at',i.expires_at) order by i.purchased_at desc) from public.reward_inventory i join public.reward_catalog c using(item_key) where i.user_id=target_user),'[]'::jsonb));
end $$;
revoke all on function public.admin_reward_user_detail(uuid) from public,anon;
grant execute on function public.admin_reward_user_detail(uuid) to authenticated;

create or replace function public.get_my_reward_wallet_summary()
returns jsonb language plpgsql stable security definer set search_path=public,auth,pg_temp set row_security=off as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not public.is_active_user() then raise exception 'Active account required' using errcode='42501'; end if;
 return jsonb_build_object(
  'balance',coalesce((select balance from public.coin_wallets where user_id=uid),0),
  'total_earned',coalesce((select total_earned from public.coin_wallets where user_id=uid),0),
  'total_spent',coalesce(-(select sum(amount) from public.coin_transactions where user_id=uid and amount<0),0),
  'earned_today',coalesce((select sum(amount) from public.coin_transactions where user_id=uid and amount>0 and created_at>=date_trunc('day',now())),0),
  'earned_week',coalesce((select sum(amount) from public.coin_transactions where user_id=uid and amount>0 and created_at>=date_trunc('week',now())),0),
  'earned_month',coalesce((select sum(amount) from public.coin_transactions where user_id=uid and amount>0 and created_at>=date_trunc('month',now())),0));
end $$;
revoke all on function public.get_my_reward_wallet_summary() from public,anon;
grant execute on function public.get_my_reward_wallet_summary() to authenticated;

-- Configurable achievements for real post, reel, comment, follower, and like activity.
alter table public.reward_achievements add column if not exists coin_reward integer not null default 0;
alter table public.reward_achievements add column if not exists xp_reward integer not null default 0;
alter table public.reward_achievements add column if not exists updated_at timestamptz not null default now();
alter table public.reward_achievements drop constraint if exists reward_achievements_rewards_check;
alter table public.reward_achievements add constraint reward_achievements_rewards_check check(coin_reward>=0 and xp_reward>=0);
create or replace function public.evaluate_reward_achievements(target_user uuid)
returns void language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
declare a record; activity_count bigint; bal integer;
begin
 if target_user is null then return; end if;
 for a in select * from public.reward_achievements where active loop
  activity_count:=case a.activity
   when 'post' then (select count(*) from public.posts p where p.owner=target_user and p.media_type<>'video')
   when 'reel' then (select count(*) from public.posts p where p.owner=target_user and p.media_type='video')
   when 'comment' then (select count(*) from public.post_comments c where c.owner=target_user)
   when 'follower' then (select count(*) from public.follows f where f.followed=target_user)
   when 'like' then (select count(*) from public.post_likes l join public.posts p on p.id=l.post_id where p.owner=target_user)
   when 'streak' then coalesce((select rp.streak_days from public.reward_progress rp where rp.user_id=target_user),0)
   else 0 end;
  if activity_count>=a.target_count then
   insert into public.user_reward_achievements(user_id,achievement_key) values(target_user,a.key) on conflict do nothing;
   if found then
    insert into public.reward_progress(user_id,xp) values(target_user,a.xp_reward) on conflict(user_id) do update set xp=public.reward_progress.xp+excluded.xp,updated_at=now();
    if a.coin_reward>0 then
     insert into public.coin_wallets(user_id) values(target_user) on conflict do nothing;
     update public.coin_wallets set balance=balance+a.coin_reward,total_earned=total_earned+a.coin_reward,updated_at=now() where user_id=target_user returning balance into bal;
     insert into public.coin_transactions(user_id,amount,reason,reference_key) values(target_user,a.coin_reward,'Achievement: '||a.title,'achievement:'||a.key) on conflict(user_id,reference_key) do nothing;
    end if;
   end if;
  end if;
 end loop;
end $$;
revoke all on function public.evaluate_reward_achievements(uuid) from public,anon,authenticated;

create or replace function public.reward_activity_achievement_trigger()
returns trigger language plpgsql security definer set search_path=public,pg_temp set row_security=off as $$
declare target_user uuid;
begin
 if tg_table_name='posts' then target_user:=new.owner;
 elsif tg_table_name='post_comments' then target_user:=new.owner;
 elsif tg_table_name='follows' then target_user:=new.followed;
 elsif tg_table_name='post_likes' then select p.owner into target_user from public.posts p where p.id=new.post_id;
 end if;
 perform public.evaluate_reward_achievements(target_user);
 return new;
end $$;
drop trigger if exists reward_achievement_post_insert on public.posts;
create trigger reward_achievement_post_insert after insert on public.posts for each row execute function public.reward_activity_achievement_trigger();
drop trigger if exists reward_achievement_comment_insert on public.post_comments;
create trigger reward_achievement_comment_insert after insert on public.post_comments for each row execute function public.reward_activity_achievement_trigger();
drop trigger if exists reward_achievement_follow_insert on public.follows;
create trigger reward_achievement_follow_insert after insert on public.follows for each row execute function public.reward_activity_achievement_trigger();
drop trigger if exists reward_achievement_like_insert on public.post_likes;
create trigger reward_achievement_like_insert after insert on public.post_likes for each row execute function public.reward_activity_achievement_trigger();

insert into public.reward_achievements(key,title,description,activity,target_count,coin_reward,xp_reward,active) values
 ('first_post','First Post Published','Publish your first post on TRELQO.','post',1,5,10,true),
 ('first_reel','First Reel Uploaded','Share your first video reel.','reel',1,5,10,true),
 ('first_comment','First Conversation','Leave your first comment.','comment',1,2,5,true),
 ('community_100','Community Builder','Reach 100 followers.','follower',100,25,50,true),
 ('creator_100_likes','Creator Spark','Receive 100 likes across your posts.','like',100,25,50,true),
 ('seven_day_streak','Seven Day Journey','Build a 7 day activity streak.','streak',7,30,50,true)
on conflict(key) do nothing;

create or replace function public.claim_daily_reward_streak()
returns jsonb language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
declare uid uuid:=auth.uid(); today date:=current_date; prior date; days_now integer; bal integer; award integer;
begin
 if uid is null or not public.is_active_user() then raise exception 'Active account required' using errcode='42501'; end if;
 insert into public.reward_progress(user_id) values(uid) on conflict do nothing;
 select last_claimed_on,streak_days into prior,days_now from public.reward_progress where user_id=uid for update;
 if prior=today then raise exception 'Daily streak already claimed'; end if;
 days_now:=case when prior=today-1 then coalesce(days_now,0)+1 else 1 end;
 award:=case when days_now in (3,7,14,30) then 10 else 1 end;
 update public.reward_progress set streak_days=days_now,last_claimed_on=today,updated_at=now() where user_id=uid;
 insert into public.coin_wallets(user_id) values(uid) on conflict do nothing;
 update public.coin_wallets set balance=balance+award,total_earned=total_earned+award,updated_at=now() where user_id=uid returning balance into bal;
 insert into public.coin_transactions(user_id,amount,reason,reference_key) values(uid,award,'Daily streak reward','streak:'||today::text);
 insert into public.reward_progress(user_id,xp) values(uid,5) on conflict(user_id) do update set xp=public.reward_progress.xp+5,updated_at=now();
 perform public.evaluate_reward_achievements(uid);
 insert into public.notifications(user_id,actor_id,kind,title,body,target_type,target_id) values(uid,uid,'system','Daily streak reward','You earned '||award||' coins for your daily streak.','rewards',uid::text);
 return jsonb_build_object('streak_days',days_now,'coins',award,'balance',bal);
end $$;
revoke all on function public.claim_daily_reward_streak() from public,anon;
grant execute on function public.claim_daily_reward_streak() to authenticated;

create or replace function public.get_reward_balance_leaderboard(page_size integer default 50,page_offset integer default 0)
returns table(user_id uuid,username text,display_name text,avatar_url text,balance integer,total_earned integer,feature_count bigint,achievement_count bigint,rank bigint)
language plpgsql stable security definer set search_path=public,auth,pg_temp set row_security=off as $$
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required' using errcode='42501'; end if;
 return query select p.id,p.username::text,p.name::text,p.avatar_url,coalesce(w.balance,0),coalesce(w.total_earned,0),
  (select count(*) from public.reward_inventory i where i.user_id=p.id),
  (select count(*) from public.user_reward_achievements a where a.user_id=p.id),
  row_number() over(order by coalesce(w.balance,0) desc,coalesce(w.total_earned,0) desc,p.id)
 from public.profiles p left join public.coin_wallets w on w.user_id=p.id
 where p.account_status='active'
 order by coalesce(w.balance,0) desc,coalesce(w.total_earned,0) desc,p.id
 limit greatest(1,least(page_size,100)) offset greatest(page_offset,0);
end $$;
revoke all on function public.get_reward_balance_leaderboard(integer,integer) from public,anon;
grant execute on function public.get_reward_balance_leaderboard(integer,integer) to authenticated;

-- Publish only a refresh signal, never wallet rows or user identifiers.
create or replace function public.broadcast_reward_leaderboard_refresh()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform realtime.send(jsonb_build_object('changed_at',now()),'wallet_updated','rewards-leaderboard',false);
 return new;
end $$;
revoke all on function public.broadcast_reward_leaderboard_refresh() from public,anon,authenticated;
drop trigger if exists reward_wallet_leaderboard_broadcast on public.coin_wallets;
create trigger reward_wallet_leaderboard_broadcast after insert or update of balance on public.coin_wallets for each row execute function public.broadcast_reward_leaderboard_refresh();

create or replace function public.admin_save_achievement(achievement_key text,achievement_title text,achievement_description text,activity_key text,target_count integer,coin_amount integer,xp_amount integer,is_active boolean)
returns void language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 if achievement_key !~ '^[a-z][a-z0-9_]{2,63}$' or activity_key not in ('post','reel','comment','follower','like','streak') or target_count<1 or coin_amount<0 or xp_amount<0 or char_length(trim(achievement_title)) not between 1 and 100 then raise exception 'Invalid achievement configuration'; end if;
 insert into public.reward_achievements(key,title,description,activity,target_count,coin_reward,xp_reward,active) values(achievement_key,trim(achievement_title),coalesce(achievement_description,''),activity_key,target_count,coin_amount,xp_amount,is_active)
 on conflict(key) do update set title=excluded.title,description=excluded.description,activity=excluded.activity,target_count=excluded.target_count,coin_reward=excluded.coin_reward,xp_reward=excluded.xp_reward,active=excluded.active,updated_at=now();
 insert into public.reward_admin_audit(admin_id,action,target,details) values(auth.uid(),'achievement_saved',achievement_key,jsonb_build_object('active',is_active,'activity',activity_key,'target',target_count));
end $$;
revoke all on function public.admin_save_achievement(text,text,text,text,integer,integer,integer,boolean) from public,anon;
grant execute on function public.admin_save_achievement(text,text,text,text,integer,integer,integer,boolean) to authenticated;

create or replace function public.get_my_reward_center()
returns jsonb language plpgsql stable security definer set search_path=public,auth,pg_temp set row_security=off as $$
declare uid uuid:=auth.uid(); result jsonb;
begin
 if uid is null or not public.is_active_user() then raise exception 'Active account required' using errcode='42501'; end if;
 select jsonb_build_object('progress',coalesce((select to_jsonb(rp) from public.reward_progress rp where rp.user_id=uid),'{}'::jsonb),
  'missions',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'key',m.key,'title',m.title,'description',m.description,'cadence',m.cadence,'activity',m.activity,'target_count',m.target_count,'coin_reward',m.coin_reward,'xp_reward',m.xp_reward,'progress',case m.activity when 'post' then (select count(*) from public.posts p where p.owner=uid and p.created_at::date>=case when m.cadence='daily' then current_date else date_trunc('week',current_date)::date end) when 'comment' then (select count(*) from public.post_comments c where c.owner=uid and c.created_at::date>=case when m.cadence='daily' then current_date else date_trunc('week',current_date)::date end) else 0 end,'claimed',exists(select 1 from public.reward_mission_claims cl where cl.user_id=uid and cl.mission_id=m.id and cl.period_start=case when m.cadence='daily' then current_date else date_trunc('week',current_date)::date end))) from public.reward_missions m where m.active),'[]'::jsonb),
  'achievements',coalesce((select jsonb_agg(jsonb_build_object('key',a.key,'title',a.title,'description',a.description,'activity',a.activity,'target_count',a.target_count,'coin_reward',a.coin_reward,'xp_reward',a.xp_reward,'unlocked',ua.unlocked_at is not null,'unlocked_at',ua.unlocked_at) order by a.title) from public.reward_achievements a left join public.user_reward_achievements ua on ua.user_id=uid and ua.achievement_key=a.key where a.active),'[]'::jsonb),
  'referrals',coalesce((select jsonb_agg(to_jsonb(r)) from public.reward_referrals r where r.referrer_id=uid),'[]'::jsonb)) into result;
 return result;
end $$;
revoke all on function public.get_my_reward_center() from public,anon;
grant execute on function public.get_my_reward_center() to authenticated;

-- Realtime is additive; keep the existing wallet and transaction publication intact.
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='reward_catalog') then alter publication supabase_realtime add table public.reward_catalog; end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='reward_inventory') then alter publication supabase_realtime add table public.reward_inventory; end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='user_feature_entitlements') then alter publication supabase_realtime add table public.user_feature_entitlements; end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='user_reward_achievements') then alter publication supabase_realtime add table public.user_reward_achievements; end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='reward_mission_claims') then alter publication supabase_realtime add table public.reward_mission_claims; end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='reward_admin_audit') then alter publication supabase_realtime add table public.reward_admin_audit; end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='reward_purchase_history') then alter publication supabase_realtime add table public.reward_purchase_history; end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='reward_categories') then alter publication supabase_realtime add table public.reward_categories; end if;
 end if;
end $$;

commit;
