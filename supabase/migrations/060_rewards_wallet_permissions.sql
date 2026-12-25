begin;

-- RLS decides which rows a signed-in member can read. These grants provide
-- the table-level SELECT privilege that the Rewards Hub client also needs.
alter table public.coin_wallets enable row level security;
alter table public.coin_transactions enable row level security;
alter table public.reward_inventory enable row level security;

drop policy if exists coin_wallet_owner_read on public.coin_wallets;
create policy coin_wallet_owner_read on public.coin_wallets
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists coin_tx_owner_read on public.coin_transactions;
create policy coin_tx_owner_read on public.coin_transactions
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists reward_inventory_owner_read on public.reward_inventory;
create policy reward_inventory_owner_read on public.reward_inventory
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

revoke all on public.coin_wallets, public.coin_transactions, public.reward_inventory from anon;
revoke insert, update, delete on public.coin_wallets, public.coin_transactions, public.reward_inventory from anon, authenticated;
grant select on public.coin_wallets, public.coin_transactions, public.reward_inventory to authenticated;

-- Keep the collectible badge schema present even on databases where the
-- earlier Rewards Hub migration was only partly applied.
alter table public.profiles add column if not exists reward_badge text;
alter table public.profiles drop constraint if exists profiles_reward_badge_check;
alter table public.profiles add constraint profiles_reward_badge_check
  check (reward_badge is null or reward_badge in ('diamond'));

create or replace function public.protect_reward_badge_profile_field()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
set row_security = off as $$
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
create trigger protect_reward_badge_profile
  before update of reward_badge on public.profiles
  for each row execute function public.protect_reward_badge_profile_field();

notify pgrst, 'reload schema';
commit;
