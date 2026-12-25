begin;

alter table public.reward_progress add column if not exists referral_code text;
create unique index if not exists reward_progress_referral_code_idx on public.reward_progress(referral_code) where referral_code is not null;

create or replace function public.get_reward_leaderboard(period_key text default 'all', page_size integer default 50, page_offset integer default 0)
returns table(user_id uuid,username text,display_name text,avatar_url text,verification_badge text,lifetime_coins bigint,xp bigint,level integer,rank bigint)
language plpgsql stable security definer set search_path=public,auth,pg_temp set row_security=off as $$
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required' using errcode='42501'; end if;
 if period_key not in ('all','week') then raise exception 'Unsupported leaderboard period'; end if;
 return query with scores as (
  select p.id,p.username::text,p.name::text,p.avatar_url,p.verification_badge::text,
   case when period_key='all' then coalesce(w.total_earned,0)::bigint else coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id=p.id and t.amount>0 and t.created_at>=date_trunc('week',now())),0)::bigint end as coins,
   coalesce(rp.xp,0)::bigint as xp
  from public.profiles p join public.coin_wallets w on w.user_id=p.id left join public.reward_progress rp on rp.user_id=p.id
  where p.account_status='active'
 ) select s.id,s.username,s.name,s.avatar_url,s.verification_badge,s.coins,s.xp,(s.xp/100+1)::integer,
  row_number() over(order by s.coins desc,s.xp desc,s.id)
 from scores s order by s.coins desc,s.xp desc,s.id
 limit greatest(1,least(page_size,100)) offset greatest(page_offset,0);
end $$;

create or replace function public.ensure_my_referral_code()
returns text language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
declare uid uuid:=auth.uid(); code text;
begin
 if uid is null or not public.is_active_user() then raise exception 'Active account required' using errcode='42501'; end if;
 insert into public.reward_progress(user_id) values(uid) on conflict(user_id) do nothing;
 select referral_code into code from public.reward_progress where user_id=uid;
 if code is null then
  code:=upper(substr(replace(uid::text,'-',''),1,10));
  update public.reward_progress set referral_code=code where user_id=uid and referral_code is null;
  select referral_code into code from public.reward_progress where user_id=uid;
 end if;
 return code;
end $$;

create or replace function public.apply_reward_referral(code text)
returns void language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
declare owner_id uuid;
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required' using errcode='42501'; end if;
 select user_id into owner_id from public.reward_progress where upper(referral_code)=upper(trim(code));
 if owner_id is null then raise exception 'Referral code is invalid'; end if;
 if owner_id=auth.uid() then raise exception 'You cannot use your own referral code'; end if;
 insert into public.reward_referrals(referrer_id,referred_id) values(owner_id,auth.uid());
end $$;

revoke all on function public.get_reward_leaderboard(text,integer,integer) from public,anon;
grant execute on function public.get_reward_leaderboard(text,integer,integer) to authenticated;
revoke all on function public.ensure_my_referral_code() from public,anon;
grant execute on function public.ensure_my_referral_code() to authenticated;
revoke all on function public.apply_reward_referral(text) from public,anon;
grant execute on function public.apply_reward_referral(text) to authenticated;
commit;
