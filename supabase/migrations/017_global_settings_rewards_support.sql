begin;

-- Founder identity is explicit and protected by database-side admin checks.
create table if not exists public.platform_config (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
insert into public.platform_config(key, value)
values ('founder_user_id', 'a58b6a93-3330-4686-9acd-f6bfc015df11')
on conflict (key) do update set value = excluded.value, updated_at = now();
revoke all on public.platform_config from anon, authenticated;

create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = public, auth, pg_temp set row_security = off as $$
  select auth.uid() is not null and (
    auth.uid()::text = (select value from public.platform_config where key = 'founder_user_id')
    or exists (select 1 from auth.users u where u.id = auth.uid()
      and lower(u.email) = 'trelqotechcontact@gmail.com' and u.email_confirmed_at is not null)
  );
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;
update public.profiles set role = 'admin'
where id = 'a58b6a93-3330-4686-9acd-f6bfc015df11'::uuid;

alter table public.profiles
  add column if not exists registration_number bigint,
  add column if not exists registered_at timestamptz,
  add column if not exists verification_badge text,
  add column if not exists verification_awarded_at timestamptz,
  add column if not exists qualifying_content_count integer not null default 0,
  add column if not exists app_language text not null default 'en',
  add column if not exists content_language text not null default 'en',
  add column if not exists video_language text not null default 'any',
  add column if not exists feed_language text not null default 'any',
  add column if not exists notification_preferences jsonb not null default '{}'::jsonb,
  add column if not exists reduced_motion boolean not null default false,
  add column if not exists font_scale numeric(3,2) not null default 1.00;
grant update (app_language,content_language,video_language,feed_language,notification_preferences,reduced_motion,font_scale)
  on public.profiles to authenticated;
alter table public.profiles drop constraint if exists profiles_verification_badge_check;
alter table public.profiles add constraint profiles_verification_badge_check
  check (verification_badge is null or verification_badge in ('golden','blue','black','silver','white','red'));

create sequence if not exists public.profile_registration_seq;
create or replace function public.assign_profile_registration()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare n bigint;
begin
  if new.registration_number is null then
    n := nextval('public.profile_registration_seq');
    new.registration_number := n;
    new.registered_at := coalesce(new.registered_at, new.created_at, now());
    if new.id = (select value::uuid from public.platform_config where key='founder_user_id') then
      new.verification_badge := 'golden';
    elsif n = 1 then new.verification_badge := 'blue';
    elsif n <= 3 then new.verification_badge := 'black';
    elsif n <= 10 then new.verification_badge := 'silver';
    end if;
  end if;
  return new;
end; $$;
with ordered as (
  select id, row_number() over(order by created_at, id) n from public.profiles where registration_number is null
)
update public.profiles p set registration_number=o.n,
  registered_at=coalesce(p.created_at, now()),
  verification_badge=case when p.id='a58b6a93-3330-4686-9acd-f6bfc015df11'::uuid then 'golden'
    when o.n=1 then 'blue' when o.n<=3 then 'black' when o.n<=10 then 'silver' else p.verification_badge end
from ordered o where p.id=o.id;
select setval('public.profile_registration_seq', greatest(coalesce((select max(registration_number) from public.profiles),0),1));
update public.profiles set verification_badge='golden', verification_awarded_at=coalesce(verification_awarded_at,now())
where id='a58b6a93-3330-4686-9acd-f6bfc015df11'::uuid;
drop trigger if exists profiles_registration_badge on public.profiles;
create trigger profiles_registration_badge before insert on public.profiles
for each row execute function public.assign_profile_registration();
create index if not exists profiles_leaderboard_idx on public.profiles (account_status, verification_badge, registration_number);

create or replace function public.get_global_leaderboard(mode text default 'followers', row_limit integer default 100, row_offset integer default 0)
returns table(user_id uuid, username text, display_name text, avatar_url text, verification_badge text,
  follower_count bigint, following_count bigint, post_count bigint, reel_count bigint, rank bigint, registration_number bigint)
language sql stable security definer set search_path=public,pg_temp set row_security=off as $$
  with stats as (
    select p.id,p.username,p.name,p.avatar_url,p.verification_badge,p.registration_number,
      (select count(*) from public.follows f where f.followed=p.id) followers,
      (select count(*) from public.follows f where f.follower=p.id) following,
      (select count(*) from public.posts po where po.owner=p.id) posts,
      (select count(*) from public.posts po where po.owner=p.id and po.media_type='video') reels
    from public.profiles p where p.account_status='active'
  ), ordered as (
    select s.*, row_number() over(order by
      case when mode='verified' and s.verification_badge='golden' then 0 else 1 end,
      case when mode='verified' then case s.verification_badge when 'golden' then 1 when 'blue' then 2 when 'black' then 3 when 'silver' then 4 when 'white' then 5 when 'red' then 6 else 7 end else 0 end,
      s.followers desc,s.registration_number asc) r
    from stats s where mode<>'verified' or s.verification_badge is not null
  )
  select id,username,name,avatar_url,verification_badge,followers,following,posts,reels,r,registration_number
  from ordered order by r limit greatest(1,least(row_limit,100)) offset greatest(0,row_offset);
$$;
revoke all on function public.get_global_leaderboard(text,integer,integer) from public;
grant execute on function public.get_global_leaderboard(text,integer,integer) to authenticated;

create table if not exists public.verification_applications (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
  full_name text not null, username text not null, category text not null, reason text not null,
  supporting_info text not null default '', status text not null default 'pending' check(status in ('pending','approved','rejected')),
  admin_note text, reviewed_by uuid references public.profiles(id), created_at timestamptz not null default now(), reviewed_at timestamptz
);
create unique index if not exists verification_one_pending_idx on public.verification_applications(user_id) where status='pending';
alter table public.verification_applications enable row level security;
drop policy if exists verification_apps_read on public.verification_applications;
create policy verification_apps_read on public.verification_applications for select to authenticated
using (user_id=auth.uid() or public.is_admin());
drop policy if exists verification_apps_insert on public.verification_applications;
create policy verification_apps_insert on public.verification_applications for insert to authenticated
with check (user_id=auth.uid() and status='pending');
drop policy if exists verification_apps_admin_update on public.verification_applications;
create policy verification_apps_admin_update on public.verification_applications for update to authenticated
using(public.is_admin()) with check(public.is_admin());

create table if not exists public.verification_history (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
  badge text, action text not null, actor_id uuid references public.profiles(id), reason text not null default '',
  created_at timestamptz not null default now()
);
alter table public.verification_history enable row level security;
drop policy if exists verification_history_read on public.verification_history;
create policy verification_history_read on public.verification_history for select to authenticated
using(user_id=auth.uid() or public.is_admin());
revoke insert,update,delete on public.verification_history from anon,authenticated;

create or replace function public.track_qualifying_post()
returns trigger language plpgsql security definer set search_path=public,pg_temp set row_security=off as $$
declare next_count integer;
begin
  update public.profiles set qualifying_content_count=qualifying_content_count+1
    where id=new.owner returning qualifying_content_count into next_count;
  if next_count=100 then
    update public.profiles set verification_badge='white',verification_awarded_at=now()
      where id=new.owner and verification_badge is null;
    if found then
      insert into public.verification_history(user_id,badge,action,reason) values(new.owner,'white','awarded','Reached 100 published posts or reels');
      insert into public.notifications(user_id,kind,title,body,target_type,target_id)
        values(new.owner,'system','White Verified earned','You reached 100 qualifying posts or reels.','profile',new.owner::text);
    end if;
  end if;
  insert into public.coin_wallets(user_id) values(new.owner) on conflict do nothing;
  insert into public.coin_transactions(user_id,amount,reason,reference_key)
    values(new.owner,1,'Daily qualifying post','daily-post:'||current_date::text) on conflict(user_id,reference_key) do nothing;
  if found then update public.coin_wallets set balance=balance+1,total_earned=total_earned+1,updated_at=now() where user_id=new.owner; end if;
  return new;
end; $$;
drop trigger if exists posts_qualifying_reward on public.posts;
create trigger posts_qualifying_reward after insert on public.posts for each row execute function public.track_qualifying_post();

create or replace function public.refresh_red_verified()
returns trigger language plpgsql security definer set search_path=public,pg_temp set row_security=off as $$
declare old_holder uuid; new_holder uuid;
begin
  select id into old_holder from public.profiles where verification_badge='red' limit 1;
  select p.id into new_holder from public.profiles p where p.account_status='active'
    and p.id<>(select value::uuid from public.platform_config where key='founder_user_id')
    order by (select count(*) from public.follows f where f.followed=p.id) desc,p.registration_number asc limit 1;
  if old_holder is distinct from new_holder then
    if old_holder is not null then
      update public.profiles set verification_badge=null,verification_awarded_at=null where id=old_holder and verification_badge='red';
      insert into public.verification_history(user_id,badge,action,reason) values(old_holder,'red','transferred','Another eligible account became the follower leader');
    end if;
    if new_holder is not null then
      update public.profiles set verification_badge='red',verification_awarded_at=now() where id=new_holder and verification_badge is null;
      if found then insert into public.verification_history(user_id,badge,action,reason) values(new_holder,'red','awarded','Current eligible follower leader'); end if;
    end if;
  end if;
  return coalesce(new,old);
end; $$;
drop trigger if exists follows_red_verified on public.follows;
create trigger follows_red_verified after insert or delete on public.follows for each row execute function public.refresh_red_verified();

create table if not exists public.coin_wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  balance integer not null default 0 check(balance>=0), total_earned integer not null default 0 check(total_earned>=0), updated_at timestamptz not null default now()
);
create table if not exists public.coin_transactions (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
  amount integer not null check(amount<>0), reason text not null, reference_key text,
  actor_id uuid references public.profiles(id), created_at timestamptz not null default now(), unique(user_id, reference_key)
);
create table if not exists public.reward_inventory (
  user_id uuid not null references public.profiles(id) on delete cascade, item_key text not null,
  purchased_at timestamptz not null default now(), primary key(user_id,item_key)
);
alter table public.coin_wallets enable row level security;
alter table public.coin_transactions enable row level security;
alter table public.reward_inventory enable row level security;
drop policy if exists coin_wallet_owner_read on public.coin_wallets;
create policy coin_wallet_owner_read on public.coin_wallets for select to authenticated using(user_id=auth.uid() or public.is_admin());
drop policy if exists coin_tx_owner_read on public.coin_transactions;
create policy coin_tx_owner_read on public.coin_transactions for select to authenticated using(user_id=auth.uid() or public.is_admin());
drop policy if exists reward_inventory_owner_read on public.reward_inventory;
create policy reward_inventory_owner_read on public.reward_inventory for select to authenticated using(user_id=auth.uid() or public.is_admin());
revoke insert,update,delete on public.coin_wallets, public.coin_transactions, public.reward_inventory from anon, authenticated;

create or replace function public.claim_daily_post_coin(target_post uuid)
returns integer language plpgsql security definer set search_path=public,pg_temp set row_security=off as $$
declare result_balance integer;
begin
  if auth.uid() is null or not exists(select 1 from public.posts p where p.id=target_post and p.owner=auth.uid()) then raise exception 'Post not found'; end if;
  if not exists(select 1 from public.posts p where p.id=target_post and p.created_at::date=current_date) then raise exception 'Only a new post can earn today’s reward'; end if;
  insert into public.coin_wallets(user_id) values(auth.uid()) on conflict do nothing;
  insert into public.coin_transactions(user_id,amount,reason,reference_key) values(auth.uid(),1,'Daily qualifying post','daily-post:'||current_date::text)
    on conflict(user_id,reference_key) do nothing;
  if found then update public.coin_wallets set balance=balance+1,total_earned=total_earned+1,updated_at=now() where user_id=auth.uid(); end if;
  select balance into result_balance from public.coin_wallets where user_id=auth.uid(); return result_balance;
end; $$;
revoke all on function public.claim_daily_post_coin(uuid) from public;
grant execute on function public.claim_daily_post_coin(uuid) to authenticated;

create or replace function public.purchase_reward(item text)
returns integer language plpgsql security definer set search_path=public,pg_temp set row_security=off as $$
declare balance_now integer;
begin
  if auth.uid() is null or item not in ('profile_frame','animated_border','neon_username','profile_banner','chat_theme','reaction_pack','profile_decoration') then raise exception 'Invalid reward'; end if;
  insert into public.coin_wallets(user_id) values(auth.uid()) on conflict do nothing;
  if exists(select 1 from public.reward_inventory where user_id=auth.uid() and item_key=item) then raise exception 'Already owned'; end if;
  update public.coin_wallets set balance=balance-200,updated_at=now() where user_id=auth.uid() and balance>=200;
  if not found then raise exception 'Not enough coins'; end if;
  insert into public.reward_inventory(user_id,item_key) values(auth.uid(),item);
  insert into public.coin_transactions(user_id,amount,reason,reference_key) values(auth.uid(),-200,'Reward store purchase: '||item,'purchase:'||item);
  select balance into balance_now from public.coin_wallets where user_id=auth.uid(); return balance_now;
end; $$;
revoke all on function public.purchase_reward(text) from public;
grant execute on function public.purchase_reward(text) to authenticated;

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(), ticket_number bigint generated always as identity unique,
  user_id uuid not null references public.profiles(id) on delete cascade, category text not null,
  subject text not null check(char_length(subject) between 3 and 200), description text not null check(char_length(description) between 10 and 20000),
  relevant_page text, attachment_path text, status text not null default 'new' check(status in ('new','in_progress','waiting_user','resolved','closed')),
  priority text not null default 'normal' check(priority in ('low','normal','high','urgent')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), resolved_at timestamptz
);
create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(), ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade, message text not null check(char_length(message) between 1 and 20000),
  is_internal boolean not null default false, created_at timestamptz not null default now()
);
create index if not exists support_tickets_owner_idx on public.support_tickets(user_id,created_at desc);
create index if not exists support_messages_ticket_idx on public.support_messages(ticket_id,created_at);
alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;
drop policy if exists support_ticket_select on public.support_tickets;
create policy support_ticket_select on public.support_tickets for select to authenticated using(user_id=auth.uid() or public.is_admin());
drop policy if exists support_ticket_insert on public.support_tickets;
create policy support_ticket_insert on public.support_tickets for insert to authenticated with check(user_id=auth.uid());
drop policy if exists support_ticket_update on public.support_tickets;
create policy support_ticket_update on public.support_tickets for update to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists support_message_select on public.support_messages;
create policy support_message_select on public.support_messages for select to authenticated using(
  (not is_internal and exists(select 1 from public.support_tickets t where t.id=ticket_id and t.user_id=auth.uid())) or public.is_admin()
);
drop policy if exists support_message_insert on public.support_messages;
create policy support_message_insert on public.support_messages for insert to authenticated with check(
  sender_id=auth.uid() and not is_internal and exists(select 1 from public.support_tickets t where t.id=ticket_id and (t.user_id=auth.uid() or public.is_admin()))
);
create or replace function public.send_support_message(target_ticket uuid, body text, internal_note boolean default false)
returns uuid language plpgsql security definer set search_path=public,pg_temp set row_security=off as $$
declare created_id uuid; owner_id uuid;
begin
  if auth.uid() is null or char_length(btrim(body)) not between 1 and 20000 then raise exception 'Message is required'; end if;
  select user_id into owner_id from public.support_tickets where id=target_ticket;
  if owner_id is null or (owner_id<>auth.uid() and not public.is_admin()) then raise exception 'Ticket access denied'; end if;
  if internal_note and not public.is_admin() then raise exception 'Admin access required'; end if;
  insert into public.support_messages(ticket_id,sender_id,message,is_internal) values(target_ticket,auth.uid(),btrim(body),internal_note) returning id into created_id;
  if not internal_note then update public.support_tickets set updated_at=now(), status=case when public.is_admin() then 'waiting_user' else 'in_progress' end where id=target_ticket; end if;
  return created_id;
end; $$;
revoke all on function public.send_support_message(uuid,text,boolean) from public;
grant execute on function public.send_support_message(uuid,text,boolean) to authenticated;

-- Storage is private; clients only read attachments through authenticated RLS.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('support-attachments','support-attachments',false,10485760,array['image/jpeg','image/png','image/webp']) on conflict(id) do nothing;
drop policy if exists support_attachment_access on storage.objects;
create policy support_attachment_access on storage.objects for select to authenticated using(
  bucket_id='support-attachments' and (public.is_admin() or (storage.foldername(name))[1]=auth.uid()::text)
);
drop policy if exists support_attachment_upload on storage.objects;
create policy support_attachment_upload on storage.objects for insert to authenticated with check(bucket_id='support-attachments' and (storage.foldername(name))[1]=auth.uid()::text);

create or replace function public.notify_support_activity()
returns trigger language plpgsql security definer set search_path=public,pg_temp set row_security=off as $$
declare founder uuid; owner_id uuid; ticket_no bigint; recipient uuid;
begin
  founder := (select value::uuid from public.platform_config where key='founder_user_id');
  if tg_table_name='support_tickets' then
    ticket_no := new.ticket_number; owner_id:=new.user_id; recipient:=founder;
    insert into public.notifications(user_id,kind,title,body,target_type,target_id)
    values(recipient,'system','New support report','Ticket #'||ticket_no||': '||new.subject,'support',new.id::text);
  else
    select user_id,ticket_number into owner_id,ticket_no from public.support_tickets where id=new.ticket_id;
    if new.is_internal then return new; end if;
    recipient := case when new.sender_id=owner_id then founder else owner_id end;
    if recipient is not null and recipient<>new.sender_id then
      insert into public.notifications(user_id,actor_id,kind,title,body,target_type,target_id)
      values(recipient,new.sender_id,'system','Support ticket update','New reply on ticket #'||ticket_no,'support',new.ticket_id::text);
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists support_ticket_notify on public.support_tickets;
create trigger support_ticket_notify after insert on public.support_tickets for each row execute function public.notify_support_activity();
drop trigger if exists support_message_notify on public.support_messages;
create trigger support_message_notify after insert on public.support_messages for each row execute function public.notify_support_activity();

commit;
