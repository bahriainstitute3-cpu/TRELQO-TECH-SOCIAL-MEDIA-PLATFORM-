begin;

-- Web push device subscriptions. Clients may only manage their own endpoints.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null check (char_length(endpoint) between 1 and 2048),
  p256dh text not null check (char_length(p256dh) between 20 and 512),
  auth text not null check (char_length(auth) between 8 and 256),
  expiration_time bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
create unique index if not exists push_subscriptions_user_endpoint_unique on public.push_subscriptions(user_id,endpoint);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
drop policy if exists push_subscriptions_owner_select on public.push_subscriptions;
create policy push_subscriptions_owner_select on public.push_subscriptions for select to authenticated using (user_id=auth.uid());
drop policy if exists push_subscriptions_owner_insert on public.push_subscriptions;
create policy push_subscriptions_owner_insert on public.push_subscriptions for insert to authenticated with check (user_id=auth.uid() and public.is_active_user());
drop policy if exists push_subscriptions_owner_update on public.push_subscriptions;
create policy push_subscriptions_owner_update on public.push_subscriptions for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
drop policy if exists push_subscriptions_owner_delete on public.push_subscriptions;
create policy push_subscriptions_owner_delete on public.push_subscriptions for delete to authenticated using (user_id=auth.uid());

-- Service-role-only delivery idempotency prevents duplicate device deliveries.
create table if not exists public.push_notification_deliveries (
  notification_id uuid not null references public.notifications(id) on delete cascade,
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  delivered_at timestamptz not null default now(),
  primary key (notification_id, subscription_id)
);
alter table public.push_notification_deliveries enable row level security;
revoke all on public.push_notification_deliveries from public, anon, authenticated;
grant all on public.push_subscriptions, public.push_notification_deliveries to service_role;

-- Keep follow notifications DB-authored and idempotent per inserted follow row.
create or replace function public.trg_notify_follow()
returns trigger language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare actor_name text;
begin
  select p.name into actor_name from public.profiles p where p.id=new.follower;
  perform public.notify_user(new.followed,new.follower,'new_follower',
    coalesce(actor_name,'Someone') || ' started following you','', 'profile',new.follower::text);
  return new;
end;
$$;
drop trigger if exists follows_notify_trigger on public.follows;
create trigger follows_notify_trigger after insert on public.follows
for each row execute function public.trg_notify_follow();

-- The recipient's notification insert is the realtime event.
do $$
begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notifications') then
      alter publication supabase_realtime add table public.notifications;
    end if;
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;