begin;

create table if not exists public.reward_missions (
  id uuid primary key default gen_random_uuid(), key text not null unique,
  title text not null, description text not null default '', cadence text not null check(cadence in ('daily','weekly','special')),
  activity text not null check(activity in ('post','comment','login')), target_count integer not null check(target_count > 0),
  coin_reward integer not null check(coin_reward >= 0), xp_reward integer not null check(xp_reward >= 0),
  active boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.reward_mission_claims (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
  mission_id uuid not null references public.reward_missions(id) on delete cascade, period_start date not null,
  claimed_at timestamptz not null default now(), unique(user_id,mission_id,period_start)
);
create table if not exists public.reward_progress (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  xp bigint not null default 0 check(xp >= 0), streak_days integer not null default 0 check(streak_days >= 0),
  last_claimed_on date, updated_at timestamptz not null default now()
);
create table if not exists public.reward_achievements (
  key text primary key, title text not null, description text not null default '', activity text not null,
  target_count integer not null check(target_count > 0), active boolean not null default false
);
create table if not exists public.user_reward_achievements (
  user_id uuid not null references public.profiles(id) on delete cascade,
  achievement_key text not null references public.reward_achievements(key) on delete cascade,
  unlocked_at timestamptz not null default now(), primary key(user_id,achievement_key)
);
create table if not exists public.reward_referrals (
  id uuid primary key default gen_random_uuid(), referrer_id uuid not null references public.profiles(id) on delete cascade,
  referred_id uuid not null unique references public.profiles(id) on delete cascade,
  status text not null default 'pending' check(status in ('pending','successful','rejected')),
  created_at timestamptz not null default now(), resolved_at timestamptz,
  check(referrer_id <> referred_id)
);
create index if not exists reward_missions_active_idx on public.reward_missions(active,cadence);
create index if not exists reward_claim_user_time_idx on public.reward_mission_claims(user_id,claimed_at desc);
create index if not exists reward_referrals_owner_idx on public.reward_referrals(referrer_id,created_at desc);

alter table public.reward_missions enable row level security;
alter table public.reward_mission_claims enable row level security;
alter table public.reward_progress enable row level security;
alter table public.reward_achievements enable row level security;
alter table public.user_reward_achievements enable row level security;
alter table public.reward_referrals enable row level security;
drop policy if exists reward_missions_read on public.reward_missions;
create policy reward_missions_read on public.reward_missions for select to authenticated using(active or public.is_admin());
drop policy if exists reward_claims_owner_read on public.reward_mission_claims;
create policy reward_claims_owner_read on public.reward_mission_claims for select to authenticated using(user_id=auth.uid() or public.is_admin());
drop policy if exists reward_progress_owner_read on public.reward_progress;
create policy reward_progress_owner_read on public.reward_progress for select to authenticated using(user_id=auth.uid() or public.is_admin());
drop policy if exists reward_achievements_read on public.reward_achievements;
create policy reward_achievements_read on public.reward_achievements for select to authenticated using(active or public.is_admin());
drop policy if exists user_achievements_read on public.user_reward_achievements;
create policy user_achievements_read on public.user_reward_achievements for select to authenticated using(user_id=auth.uid() or public.is_admin());
drop policy if exists reward_referrals_owner_read on public.reward_referrals;
create policy reward_referrals_owner_read on public.reward_referrals for select to authenticated using(referrer_id=auth.uid() or referred_id=auth.uid() or public.is_admin());
revoke insert,update,delete on public.reward_missions,public.reward_mission_claims,public.reward_progress,public.reward_achievements,public.user_reward_achievements,public.reward_referrals from anon,authenticated;
grant select on public.reward_missions,public.reward_mission_claims,public.reward_progress,public.reward_achievements,public.user_reward_achievements,public.reward_referrals to authenticated;

create or replace function public.get_my_reward_center()
returns jsonb language plpgsql stable security definer set search_path=public,auth,pg_temp set row_security=off as $$
declare uid uuid:=auth.uid(); result jsonb;
begin
 if uid is null or not public.is_active_user() then raise exception 'Active account required' using errcode='42501'; end if;
 select jsonb_build_object(
  'progress',coalesce((select to_jsonb(rp) from public.reward_progress rp where rp.user_id=uid),'{}'::jsonb),
  'missions',coalesce((select jsonb_agg(jsonb_build_object(
   'id',m.id,'key',m.key,'title',m.title,'description',m.description,
   'cadence',m.cadence,'activity',m.activity,'target_count',m.target_count,
   'coin_reward',m.coin_reward,'xp_reward',m.xp_reward,
   'progress',case m.activity
    when 'post' then (select count(*) from public.posts p where p.owner=uid and p.created_at::date >= case when m.cadence='daily' then current_date else date_trunc('week',current_date)::date end)
    when 'comment' then (select count(*) from public.post_comments c where c.owner=uid and c.created_at::date >= case when m.cadence='daily' then current_date else date_trunc('week',current_date)::date end)
    else 0 end,
   'claimed',exists(select 1 from public.reward_mission_claims cl where cl.user_id=uid and cl.mission_id=m.id and cl.period_start=case when m.cadence='daily' then current_date else date_trunc('week',current_date)::date end)
  )) from public.reward_missions m where m.active),'[]'::jsonb),
  'achievements',coalesce((select jsonb_agg(jsonb_build_object('key',a.key,'title',a.title,'description',a.description,'unlocked',exists(select 1 from public.user_reward_achievements ua where ua.user_id=uid and ua.achievement_key=a.key))) from public.reward_achievements a where a.active),'[]'::jsonb),
  'referrals',coalesce((select jsonb_agg(to_jsonb(r)) from public.reward_referrals r where r.referrer_id=uid),'[]'::jsonb)
 ) into result; return result;
end $$;

create or replace function public.claim_reward_mission(target_mission uuid)
returns jsonb language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
declare uid uuid:=auth.uid(); m public.reward_missions%rowtype; period date; activity_count integer; new_balance integer;
begin
 if uid is null or not public.is_active_user() then raise exception 'Active account required' using errcode='42501'; end if;
 select * into m from public.reward_missions where id=target_mission and active for share;
 if not found then raise exception 'Mission unavailable'; end if;
 period:=case when m.cadence='daily' then current_date else date_trunc('week',current_date)::date end;
 if m.activity='post' then select count(*) into activity_count from public.posts where owner=uid and created_at::date>=period;
 elsif m.activity='comment' then select count(*) into activity_count from public.post_comments where owner=uid and created_at::date>=period;
 else raise exception 'This mission activity cannot be claimed automatically'; end if;
 if activity_count<m.target_count then raise exception 'Mission target has not been reached'; end if;
 insert into public.reward_mission_claims(user_id,mission_id,period_start) values(uid,m.id,period) on conflict do nothing;
 if not found then raise exception 'Mission already claimed for this period'; end if;
 insert into public.coin_wallets(user_id) values(uid) on conflict do nothing;
 update public.coin_wallets set balance=balance+m.coin_reward,total_earned=total_earned+m.coin_reward,updated_at=now() where user_id=uid returning balance into new_balance;
 if m.coin_reward>0 then insert into public.coin_transactions(user_id,amount,reason,reference_key) values(uid,m.coin_reward,'Mission: '||m.title,'mission:'||m.id::text||':'||period::text); end if;
 insert into public.reward_progress(user_id,xp) values(uid,m.xp_reward) on conflict(user_id) do update set xp=public.reward_progress.xp+excluded.xp,updated_at=now();
 return jsonb_build_object('balance',new_balance,'xp_awarded',m.xp_reward);
end $$;
revoke all on function public.get_my_reward_center() from public,anon;
grant execute on function public.get_my_reward_center() to authenticated;
revoke all on function public.claim_reward_mission(uuid) from public,anon;
grant execute on function public.claim_reward_mission(uuid) to authenticated;
commit;
