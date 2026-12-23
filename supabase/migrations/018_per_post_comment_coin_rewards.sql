begin;

-- Every new published post earns one coin for its author. The post UUID is
-- the idempotency key, so retries and duplicate trigger execution cannot pay twice.
create or replace function public.track_qualifying_post()
returns trigger language plpgsql security definer
set search_path=public,pg_temp set row_security=off as $$
declare next_count integer;
begin
  update public.profiles set qualifying_content_count=qualifying_content_count+1
    where id=new.owner returning qualifying_content_count into next_count;
  if next_count=100 then
    update public.profiles set verification_badge='white',verification_awarded_at=now()
      where id=new.owner and verification_badge is null;
    if found then
      insert into public.verification_history(user_id,badge,action,reason)
        values(new.owner,'white','awarded','Reached 100 published posts or reels');
      insert into public.notifications(user_id,kind,title,body,target_type,target_id)
        values(new.owner,'system','White Verified earned','You reached 100 qualifying posts or reels.','profile',new.owner::text);
    end if;
  end if;

  insert into public.coin_wallets(user_id) values(new.owner) on conflict do nothing;
  insert into public.coin_transactions(user_id,amount,reason,reference_key)
    values(new.owner,1,'Published post','post:'||new.id::text)
    on conflict(user_id,reference_key) do nothing;
  if found then
    update public.coin_wallets set balance=balance+1,total_earned=total_earned+1,updated_at=now()
      where user_id=new.owner;
  end if;
  return new;
end; $$;

-- Every valid new comment earns one coin for its author, without relying on a
-- client supplied balance or reward amount.
create or replace function public.award_coin_for_comment()
returns trigger language plpgsql security definer
set search_path=public,pg_temp set row_security=off as $$
begin
  insert into public.coin_wallets(user_id) values(new.owner) on conflict do nothing;
  insert into public.coin_transactions(user_id,amount,reason,reference_key)
    values(new.owner,1,'Published comment','comment:'||new.id::text)
    on conflict(user_id,reference_key) do nothing;
  if found then
    update public.coin_wallets set balance=balance+1,total_earned=total_earned+1,updated_at=now()
      where user_id=new.owner;
  end if;
  return new;
end; $$;

-- Reconcile prior daily post rewards against each author's actual post count,
-- then backfill the remaining posts so the lifetime balance is one coin/post.
with prior_daily as (
  select user_id,count(*)::bigint rewarded
  from public.coin_transactions
  where reason='Daily qualifying post'
  group by user_id
), ranked_posts as (
  select p.owner,p.id,row_number() over(partition by p.owner order by p.created_at,p.id) rn,
    coalesce(d.rewarded,0) rewarded
  from public.posts p left join prior_daily d on d.user_id=p.owner
), credited as (
  insert into public.coin_transactions(user_id,amount,reason,reference_key)
  select owner,1,'Published post','post:'||id::text
  from ranked_posts where rn>rewarded
  on conflict(user_id,reference_key) do nothing
  returning user_id,amount
), totals as (
  select user_id,sum(amount)::integer amount from credited group by user_id
)
insert into public.coin_wallets(user_id,balance,total_earned)
select user_id,amount,amount from totals
on conflict(user_id) do update set balance=public.coin_wallets.balance+excluded.balance,
  total_earned=public.coin_wallets.total_earned+excluded.total_earned,updated_at=now();

-- Comments had no per-comment payout before this migration.
with credited as (
  insert into public.coin_transactions(user_id,amount,reason,reference_key)
  select c.owner,1,'Published comment','comment:'||c.id::text
  from public.post_comments c
  on conflict(user_id,reference_key) do nothing
  returning user_id,amount
), totals as (
  select user_id,sum(amount)::integer amount from credited group by user_id
)
insert into public.coin_wallets(user_id,balance,total_earned)
select user_id,amount,amount from totals
on conflict(user_id) do update set balance=public.coin_wallets.balance+excluded.balance,
  total_earned=public.coin_wallets.total_earned+excluded.total_earned,updated_at=now();

drop trigger if exists comments_coin_reward on public.post_comments;
create trigger comments_coin_reward after insert on public.post_comments
for each row execute function public.award_coin_for_comment();

notify pgrst, 'reload schema';
commit;
