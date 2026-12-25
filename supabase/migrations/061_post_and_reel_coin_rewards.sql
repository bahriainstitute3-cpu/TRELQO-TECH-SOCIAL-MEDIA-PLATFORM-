begin;

-- One reward claim per publication. This keeps identical posts/reels eligible
-- while preventing retries or duplicate trigger execution from paying twice.
create table if not exists public.publication_coin_rewards (
  post_id uuid primary key references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  publication_type text not null check (publication_type in ('post', 'reel')),
  transaction_id uuid references public.coin_transactions(id),
  created_at timestamptz not null default now()
);
alter table public.publication_coin_rewards enable row level security;
revoke all on public.publication_coin_rewards from public, anon, authenticated;
create index if not exists publication_coin_rewards_user_type_idx
  on public.publication_coin_rewards(user_id, publication_type);

-- Recognize the old fingerprint based awards before paying the remaining
-- eligible publications. Old claims identify the publication that actually
-- received the historical transaction.
insert into public.publication_coin_rewards(post_id, user_id, publication_type, transaction_id)
select p.id, p.owner, case when p.media_type = 'video' then 'reel' else 'post' end, c.transaction_id
from public.published_content_coin_claims c
join public.posts p on p.id = c.first_post_id
join public.coin_transactions t on t.id = c.transaction_id and t.user_id = p.owner and t.amount = 5
where t.reason in ('Published post', 'Published reel')
on conflict (post_id) do nothing;

create or replace function public.award_coins_for_published_content()
returns trigger language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare
  publication_type text;
  transaction_uuid uuid;
begin
  if not exists(select 1 from public.profiles p where p.id = new.owner and p.account_status = 'active') then
    return new;
  end if;
  if nullif(btrim(coalesce(new.content, '')), '') is null
     and nullif(btrim(coalesce(new.media_url, '')), '') is null
     and not exists(select 1 from unnest(coalesce(new.media_urls, '{}'::text[])) media where nullif(btrim(media), '') is not null) then
    return new;
  end if;

  publication_type := case when new.media_type = 'video' then 'reel' else 'post' end;
  insert into public.publication_coin_rewards(post_id, user_id, publication_type)
  values (new.id, new.owner, publication_type)
  on conflict (post_id) do nothing;
  if not found then return new; end if;

  insert into public.coin_wallets(user_id) values(new.owner) on conflict (user_id) do nothing;
  insert into public.coin_transactions(user_id, amount, reason, reference_key)
  values(new.owner, 5,
    case when publication_type = 'reel' then 'Published reel' else 'Published post' end,
    'published-' || publication_type || ':' || new.id::text)
  on conflict (user_id, reference_key) do nothing
  returning id into transaction_uuid;

  if transaction_uuid is not null then
    update public.coin_wallets
    set balance = balance + 5, total_earned = total_earned + 5, updated_at = now()
    where user_id = new.owner;
    update public.publication_coin_rewards set transaction_id = transaction_uuid where post_id = new.id;
  else
    -- A prior execution may have inserted the ledger row before its claim was
    -- recorded. Treat that as paid without incrementing the wallet again.
    update public.publication_coin_rewards r set transaction_id = t.id
    from public.coin_transactions t
    where r.post_id = new.id and t.user_id = new.owner
      and t.reference_key = 'published-' || publication_type || ':' || new.id::text;
  end if;
  return new;
end;
$$;
revoke all on function public.award_coins_for_published_content() from public, anon, authenticated;
drop trigger if exists posts_published_content_coin_reward on public.posts;
create trigger posts_published_content_coin_reward
after insert on public.posts for each row execute function public.award_coins_for_published_content();

-- Credit every eligible historical publication with no recognized old or new
-- award. The unique publication key and claim primary key make this idempotent.
do $$
declare r record; txid uuid;
  paid integer;
begin
  for r in
    select p.id, p.owner, case when p.media_type = 'video' then 'reel' else 'post' end as publication_type
    from public.posts p
    join public.profiles pr on pr.id = p.owner and pr.account_status = 'active'
    where (nullif(btrim(coalesce(p.content, '')), '') is not null
       or nullif(btrim(coalesce(p.media_url, '')), '') is not null
       or exists(select 1 from unnest(coalesce(p.media_urls, '{}'::text[])) media where nullif(btrim(media), '') is not null))
    order by p.created_at, p.id
  loop
    insert into public.publication_coin_rewards(post_id, user_id, publication_type)
    values(r.id, r.owner, r.publication_type) on conflict (post_id) do nothing;
    select coalesce(sum(t.amount), 0)::integer into paid
    from public.coin_transactions t
    where t.user_id = r.owner and t.amount > 0
      and (t.reference_key = 'post:' || r.id::text
        or t.reference_key = 'published-' || r.publication_type || ':' || r.id::text
        or exists(select 1 from public.published_content_coin_claims c where c.first_post_id = r.id and c.transaction_id = t.id));
    paid := least(paid, 5);
    if paid >= 5 then
      update public.publication_coin_rewards x set transaction_id = coalesce(x.transaction_id,
        (select t.id from public.coin_transactions t where t.user_id = r.owner and t.amount > 0
          and (t.reference_key = 'published-' || r.publication_type || ':' || r.id::text
            or exists(select 1 from public.published_content_coin_claims c where c.first_post_id = r.id and c.transaction_id = t.id))
          order by t.created_at limit 1)) where x.post_id = r.id;
      continue;
    end if;
    insert into public.coin_wallets(user_id) values(r.owner) on conflict (user_id) do nothing;
    insert into public.coin_transactions(user_id, amount, reason, reference_key)
    values(r.owner, 5 - paid, case when r.publication_type = 'reel' then 'Published reel' else 'Published post' end,
      'published-' || r.publication_type || ':' || r.id::text)
    on conflict (user_id, reference_key) do nothing returning id into txid;
    if txid is not null then
      update public.coin_wallets set balance = balance + 5, total_earned = total_earned + 5, updated_at = now() where user_id = r.owner;
      update public.publication_coin_rewards set transaction_id = txid where post_id = r.id;
    else
      update public.publication_coin_rewards set transaction_id = t.id
      from public.coin_transactions t where publication_coin_rewards.post_id = r.id
        and t.user_id = r.owner and t.reference_key = 'published-' || r.publication_type || ':' || r.id::text;
    end if;
  end loop;
end;
$$;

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
    'total_reels', (select count(*) from public.posts p where p.owner = uid and p.media_type = 'video'),
    'coins_from_posts', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount > 0 and t.reason = 'Published post'), 0),
    'coins_from_reels', coalesce((select sum(t.amount) from public.coin_transactions t where t.user_id = uid and t.amount > 0 and t.reason = 'Published reel'), 0)
  );
end;
$$;
revoke all on function public.get_my_reward_wallet_summary() from public, anon;
grant execute on function public.get_my_reward_wallet_summary() to authenticated;

notify pgrst, 'reload schema';
commit;
