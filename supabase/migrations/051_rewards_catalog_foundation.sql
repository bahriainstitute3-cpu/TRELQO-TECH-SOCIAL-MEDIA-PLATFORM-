begin;

create table if not exists public.reward_catalog (
  item_key text primary key check (item_key ~ '^[a-z][a-z0-9_]{2,63}$'),
  name text not null check (char_length(name) between 1 and 100),
  description text not null default '',
  price integer not null check (price > 0),
  enabled boolean not null default false,
  feature_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.reward_catalog enable row level security;
drop policy if exists reward_catalog_read_enabled on public.reward_catalog;
create policy reward_catalog_read_enabled on public.reward_catalog for select to authenticated using (enabled or public.is_admin());
revoke insert, update, delete on public.reward_catalog from anon, authenticated;
grant select on public.reward_catalog to authenticated;

insert into public.reward_catalog(item_key,name,description,price,enabled,feature_key) values
 ('profile_frame','Profile Frame','A collectible frame for your profile.',200,false,'profile_frame'),
 ('animated_border','Animated Border','An animated profile border.',200,false,'animated_border'),
 ('neon_username','Neon Username','A highlighted username style.',200,false,'neon_username'),
 ('profile_banner','Profile Banner','A profile banner decoration.',200,false,'profile_banner'),
 ('chat_theme','Chat Theme','A personal conversation theme.',200,false,'chat_theme'),
 ('reaction_pack','Reaction Pack','An expanded reaction pack.',200,false,'reaction_pack'),
 ('profile_decoration','Profile Decoration','A profile decoration.',200,false,'profile_decoration')
on conflict (item_key) do nothing;

-- Preserve legacy reward ownership. New purchases consult the dynamic catalog
-- and use the existing wallet, inventory and immutable transaction structures.
create or replace function public.purchase_reward(item text)
returns integer language plpgsql security definer
set search_path = public, pg_temp set row_security = off
as $$
declare reward_row public.reward_catalog%rowtype; next_balance integer;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'An active account is required'; end if;
  select * into reward_row from public.reward_catalog where item_key = item and enabled for share;
  if not found then raise exception 'This reward is unavailable'; end if;
  insert into public.coin_wallets(user_id) values (auth.uid()) on conflict (user_id) do nothing;
  if exists (select 1 from public.reward_inventory where user_id = auth.uid() and item_key = item) then raise exception 'Already owned'; end if;
  update public.coin_wallets set balance = balance - reward_row.price, updated_at = now()
    where user_id = auth.uid() and balance >= reward_row.price returning balance into next_balance;
  if next_balance is null then raise exception 'Not enough coins'; end if;
  insert into public.reward_inventory(user_id, item_key) values (auth.uid(), item);
  insert into public.coin_transactions(user_id, amount, reason, reference_key)
    values (auth.uid(), -reward_row.price, 'Reward store purchase: ' || item, 'purchase:' || item);
  return next_balance;
end;
$$;
revoke all on function public.purchase_reward(text) from public, anon;
grant execute on function public.purchase_reward(text) to authenticated;

commit;
