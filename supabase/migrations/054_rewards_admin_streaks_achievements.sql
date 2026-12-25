begin;

create table if not exists public.reward_admin_audit (
 id bigint generated always as identity primary key, admin_id uuid not null references public.profiles(id),
 action text not null, target text not null, details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
alter table public.reward_admin_audit enable row level security;
drop policy if exists reward_admin_audit_read on public.reward_admin_audit;
create policy reward_admin_audit_read on public.reward_admin_audit for select to authenticated using(public.is_admin());
revoke all on public.reward_admin_audit from anon,authenticated;
grant select on public.reward_admin_audit to authenticated;

create or replace function public.admin_save_reward(item text,reward_name text,reward_description text,reward_price integer,reward_feature text,is_enabled boolean)
returns void language plpgsql security definer set search_path=public,pg_temp set row_security=off as $$
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 if item !~ '^[a-z][a-z0-9_]{2,63}$' or reward_price<1 or length(trim(reward_name)) not between 1 and 100 or trim(reward_feature)='' then raise exception 'Invalid reward configuration'; end if;
 insert into public.reward_catalog(item_key,name,description,price,feature_key,enabled) values(item,trim(reward_name),coalesce(reward_description,''),reward_price,trim(reward_feature),is_enabled)
 on conflict(item_key) do update set name=excluded.name,description=excluded.description,price=excluded.price,feature_key=excluded.feature_key,enabled=excluded.enabled,updated_at=now();
 insert into public.reward_admin_audit(admin_id,action,target,details) values(auth.uid(),'reward_saved',item,jsonb_build_object('enabled',is_enabled,'price',reward_price));
end $$;

create or replace function public.admin_save_mission(mission_key text,mission_title text,mission_description text,mission_cadence text,mission_activity text,mission_target integer,coin_amount integer,xp_amount integer,is_active boolean)
returns uuid language plpgsql security definer set search_path=public,pg_temp set row_security=off as $$
declare mid uuid;
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 if mission_key !~ '^[a-z][a-z0-9_]{2,63}$' or mission_cadence not in ('daily','weekly','special') or mission_activity not in ('post','comment','login') or mission_target<1 or coin_amount<0 or xp_amount<0 then raise exception 'Invalid mission configuration'; end if;
 insert into public.reward_missions(key,title,description,cadence,activity,target_count,coin_reward,xp_reward,active)
 values(mission_key,trim(mission_title),coalesce(mission_description,''),mission_cadence,mission_activity,mission_target,coin_amount,xp_amount,is_active)
 on conflict(key) do update set title=excluded.title,description=excluded.description,cadence=excluded.cadence,activity=excluded.activity,target_count=excluded.target_count,coin_reward=excluded.coin_reward,xp_reward=excluded.xp_reward,active=excluded.active,updated_at=now()
 returning id into mid;
 insert into public.reward_admin_audit(admin_id,action,target,details) values(auth.uid(),'mission_saved',mission_key,jsonb_build_object('active',is_active)); return mid;
end $$;

create or replace function public.claim_daily_reward_streak()
returns jsonb language plpgsql security definer set search_path=public,pg_temp set row_security=off as $$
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
 insert into public.reward_progress(user_id,xp) values(uid,5) on conflict(user_id) do update set xp=public.reward_progress.xp+5;
 insert into public.notifications(user_id,actor_id,kind,title,body,target_type,target_id) values(uid,uid,'system','Daily streak reward','You earned '||award||' coins for your daily streak.','rewards',uid::text);
 return jsonb_build_object('streak_days',days_now,'coins',award,'balance',bal);
end $$;

create or replace function public.admin_adjust_reward_wallet(target_user uuid,delta integer,adjustment_reason text)
returns integer language plpgsql security definer set search_path=public,pg_temp set row_security=off as $$
declare bal integer;
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 if delta=0 or length(trim(coalesce(adjustment_reason,'')))<8 then raise exception 'A non-zero adjustment and meaningful reason are required'; end if;
 insert into public.coin_wallets(user_id) values(target_user) on conflict do nothing;
 update public.coin_wallets set balance=balance+delta,total_earned=total_earned+greatest(delta,0),updated_at=now() where user_id=target_user and balance+delta>=0 returning balance into bal;
 if bal is null then raise exception 'Adjustment would make the wallet negative'; end if;
 insert into public.coin_transactions(user_id,amount,reason,reference_key,actor_id) values(target_user,delta,'Admin adjustment: '||trim(adjustment_reason),'admin:'||gen_random_uuid()::text,auth.uid());
 insert into public.reward_admin_audit(admin_id,action,target,details) values(auth.uid(),'wallet_adjusted',target_user::text,jsonb_build_object('amount',delta,'reason',trim(adjustment_reason)));
 return bal;
end $$;

revoke all on function public.admin_save_reward(text,text,text,integer,text,boolean) from public,anon;
grant execute on function public.admin_save_reward(text,text,text,integer,text,boolean) to authenticated;
revoke all on function public.admin_save_mission(text,text,text,text,text,integer,integer,integer,boolean) from public,anon;
grant execute on function public.admin_save_mission(text,text,text,text,text,integer,integer,integer,boolean) to authenticated;
revoke all on function public.claim_daily_reward_streak() from public,anon;
grant execute on function public.claim_daily_reward_streak() to authenticated;
revoke all on function public.admin_adjust_reward_wallet(uuid,integer,text) from public,anon;
grant execute on function public.admin_adjust_reward_wallet(uuid,integer,text) to authenticated;
commit;
