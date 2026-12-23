-- TRELQO TECH Production Extension Migration
-- Apply AFTER schema.sql, recommend.sql, and platform.sql in the Supabase SQL Editor.
-- Backend RBAC strictly restricts all administrator privileges to the verified email:
--   trelqotechcontact@gmail.com

create extension if not exists pgcrypto;

-- 1. Administrator verification (backend-enforced, never trusts frontend or profiles.role)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
set row_security = off
as $$
  select auth.uid() is not null and exists (
    select 1
    from auth.users u
    where u.id = auth.uid()
      and lower(u.email) = 'trelqotechcontact@gmail.com'
      and u.email_confirmed_at is not null
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- 2. Extend profiles with privacy, city (no coordinates!), status, created_at, and immutable role
alter table public.profiles
  add column if not exists is_private boolean not null default false,
  add column if not exists account_status text not null default 'active'
    check (account_status in ('active', 'suspended')),
  add column if not exists role text not null default 'user'
    check (role in ('user', 'admin')),
  add column if not exists city text not null default '',
  add column if not exists created_at timestamptz not null default now();

-- Ensure role column mirrors verified admin email and cannot be forged by users
update public.profiles p
set role = case
  when lower(u.email) = 'trelqotechcontact@gmail.com' and u.email_confirmed_at is not null then 'admin'
  else 'user'
end
from auth.users u
where p.id = u.id;

-- Refresh column-level update grants so users can edit privacy/city, NEVER role or account_status
revoke update on public.profiles from authenticated;
grant update (
  username, name, headline, bio, skills, location, city, is_private,
  avatar_url, cover_url, website, instagram_url, linkedin_url, youtube_url,
  links, message_privacy, updated_at
) on public.profiles to authenticated;

-- 3. Comment replies support
alter table public.post_comments
  add column if not exists parent_id uuid references public.post_comments(id) on delete cascade;
create index if not exists post_comments_post_created_idx
  on public.post_comments (post_id, created_at);

-- 4. Hashtag extraction helper index (optional fast lookup via ilike/GIN)
create index if not exists posts_content_search_idx
  on public.posts using gin (to_tsvector('english', content));

-- 5. Follow Requests (for private accounts)
create table if not exists public.follow_requests (
  requester uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  target uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (requester, target),
  check (requester <> target)
);

alter table public.follow_requests enable row level security;
drop policy if exists "Read relevant follow requests" on public.follow_requests;
create policy "Read relevant follow requests" on public.follow_requests
  for select to authenticated
  using (auth.uid() = requester or auth.uid() = target or public.is_admin());
drop policy if exists "Requester cancels own request" on public.follow_requests;
create policy "Requester cancels own request" on public.follow_requests
  for delete to authenticated
  using (auth.uid() = requester);

revoke insert, update on public.follow_requests from authenticated;
grant select, delete on public.follow_requests to authenticated;

-- 6. Notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  kind text not null check (kind in (
    'new_follower', 'follow_request', 'follow_accepted',
    'post_like', 'post_comment', 'comment_reply',
    'message_request', 'message_request_accepted', 'new_message',
    'order_update', 'booking_update', 'application_update', 'system'
  )),
  title text not null check (char_length(title) between 1 and 140),
  body text not null default '' check (char_length(body) <= 500),
  target_type text not null default '',
  target_id text not null default '',
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;
drop policy if exists "Users read own notifications" on public.notifications;
create policy "Users read own notifications" on public.notifications
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users mark own notifications read" on public.notifications;
create policy "Users mark own notifications read" on public.notifications
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users delete own notifications" on public.notifications;
create policy "Users delete own notifications" on public.notifications
  for delete to authenticated using (auth.uid() = user_id);

revoke insert on public.notifications from authenticated;
grant select, delete on public.notifications to authenticated;
grant update (is_read) on public.notifications to authenticated;

create or replace function public.notify_user(
  recipient uuid,
  actor uuid,
  notif_kind text,
  notif_title text,
  notif_body text default '',
  notif_target_type text default '',
  notif_target_id text default ''
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if recipient is null or (actor is not null and recipient = actor) then
    return;
  end if;
  insert into public.notifications (user_id, actor_id, kind, title, body, target_type, target_id)
  values (
    recipient,
    actor,
    notif_kind,
    left(coalesce(nullif(btrim(notif_title), ''), 'Notification'), 140),
    left(coalesce(notif_body, ''), 500),
    left(coalesce(notif_target_type, ''), 40),
    left(coalesce(notif_target_id, ''), 120)
  );
end;
$$;

revoke all on function public.notify_user(uuid, uuid, text, text, text, text, text) from public;

-- Follow/Request RPCs (enforce private accounts)
create or replace function public.request_or_follow_user(target_user uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  me uuid := auth.uid();
  target_private boolean;
  actor_name text;
begin
  if me is null or target_user is null or me = target_user then
    raise exception 'A valid user is required';
  end if;
  if exists (
    select 1 from public.blocked_users b
    where (b.user_id = me and b.blocked_user_id = target_user)
       or (b.user_id = target_user and b.blocked_user_id = me)
  ) then
    raise exception 'Cannot follow this account';
  end if;
  if exists (select 1 from public.follows where follower = me and followed = target_user) then
    return 'following';
  end if;

  select is_private into target_private from public.profiles where id = target_user;
  if target_private is null then
    raise exception 'Account not found';
  end if;
  select name into actor_name from public.profiles where id = me;

  if target_private then
    insert into public.follow_requests (requester, target, status, updated_at)
    values (me, target_user, 'pending', now())
    on conflict (requester, target) do update
      set status = 'pending', updated_at = now()
      where public.follow_requests.status <> 'pending';
    perform public.notify_user(
      target_user, me, 'follow_request',
      coalesce(actor_name, 'Someone') || ' requested to follow you',
      'Review this follow request in your Notifications.',
      'profile', me::text
    );
    return 'requested';
  end if;

  insert into public.follows (follower, followed) values (me, target_user)
  on conflict do nothing;
  return 'following';
end;
$$;

revoke all on function public.request_or_follow_user(uuid) from public;
grant execute on function public.request_or_follow_user(uuid) to authenticated;

create or replace function public.respond_follow_request(requester_id uuid, accept_request boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  me uuid := auth.uid();
  target_name text;
begin
  update public.follow_requests
  set status = case when accept_request then 'accepted' else 'rejected' end,
      updated_at = now()
  where requester = requester_id and target = me and status = 'pending';
  if not found then
    raise exception 'Follow request not found';
  end if;

  if accept_request then
    insert into public.follows (follower, followed) values (requester_id, me)
    on conflict do nothing;
    select name into target_name from public.profiles where id = me;
    perform public.notify_user(
      requester_id, me, 'follow_accepted',
      coalesce(target_name, 'A user') || ' accepted your follow request',
      'You can now view their profile and posts.',
      'profile', me::text
    );
  end if;
end;
$$;

revoke all on function public.respond_follow_request(uuid, boolean) from public;
grant execute on function public.respond_follow_request(uuid, boolean) to authenticated;

-- Notification triggers
create or replace function public.trg_notify_follow()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare actor_name text;
begin
  select name into actor_name from public.profiles where id = new.follower;
  perform public.notify_user(
    new.followed, new.follower, 'new_follower',
    coalesce(actor_name, 'Someone') || ' started following you',
    '', 'profile', new.follower::text
  );
  return new;
end;
$$;
drop trigger if exists follows_notify_trigger on public.follows;
create trigger follows_notify_trigger after insert on public.follows
for each row execute function public.trg_notify_follow();

create or replace function public.trg_notify_like()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare actor_name text; post_owner uuid;
begin
  select name into actor_name from public.profiles where id = new.user_id;
  select owner into post_owner from public.posts where id = new.post_id;
  perform public.notify_user(
    post_owner, new.user_id, 'post_like',
    coalesce(actor_name, 'Someone') || ' liked your post',
    '', 'post', new.post_id::text
  );
  return new;
end;
$$;
drop trigger if exists post_likes_notify_trigger on public.post_likes;
create trigger post_likes_notify_trigger after insert on public.post_likes
for each row execute function public.trg_notify_like();

create or replace function public.trg_notify_comment()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare actor_name text; post_owner uuid; parent_owner uuid;
begin
  select name into actor_name from public.profiles where id = new.owner;
  select owner into post_owner from public.posts where id = new.post_id;
  if new.parent_id is not null then
    select owner into parent_owner from public.post_comments where id = new.parent_id;
    perform public.notify_user(
      parent_owner, new.owner, 'comment_reply',
      coalesce(actor_name, 'Someone') || ' replied to your comment',
      left(new.content, 160), 'post', new.post_id::text
    );
  end if;
  if post_owner is distinct from parent_owner then
    perform public.notify_user(
      post_owner, new.owner, 'post_comment',
      coalesce(actor_name, 'Someone') || ' commented on your post',
      left(new.content, 160), 'post', new.post_id::text
    );
  end if;
  return new;
end;
$$;
drop trigger if exists post_comments_notify_trigger on public.post_comments;
create trigger post_comments_notify_trigger after insert on public.post_comments
for each row execute function public.trg_notify_comment();

create or replace function public.trg_notify_message()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare actor_name text; rec record;
begin
  select name into actor_name from public.profiles where id = new.sender;
  for rec in
    select cm.user_id, cm.status
    from public.conversation_members cm
    where cm.conversation_id = new.conversation_id
      and cm.user_id <> new.sender
      and cm.status in ('accepted', 'pending')
  loop
    perform public.notify_user(
      rec.user_id, new.sender,
      case when rec.status = 'pending' then 'message_request' else 'new_message' end,
      case when rec.status = 'pending'
        then coalesce(actor_name, 'Someone') || ' sent a message request'
        else 'New message from ' || coalesce(actor_name, 'Member')
      end,
      left(new.content, 160), 'conversation', new.conversation_id::text
    );
  end loop;
  return new;
end;
$$;
drop trigger if exists messages_notify_trigger on public.messages;
create trigger messages_notify_trigger after insert on public.messages
for each row execute function public.trg_notify_message();

create or replace function public.trg_notify_message_request_accepted()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare actor_name text; rec record;
begin
  if old.status = 'pending' and new.status = 'accepted' then
    select name into actor_name from public.profiles where id = new.user_id;
    for rec in
      select cm.user_id from public.conversation_members cm
      where cm.conversation_id = new.conversation_id
        and cm.user_id <> new.user_id
        and cm.status = 'accepted'
    loop
      perform public.notify_user(
        rec.user_id, new.user_id, 'message_request_accepted',
        coalesce(actor_name, 'A user') || ' accepted your message request',
        '', 'conversation', new.conversation_id::text
      );
    end loop;
  end if;
  return new;
end;
$$;
drop trigger if exists conversation_members_accept_notify on public.conversation_members;
create trigger conversation_members_accept_notify after update on public.conversation_members
for each row execute function public.trg_notify_message_request_accepted();

-- 7. Audit Logs & Platform Reports
create table if not exists public.admin_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text not null default '',
  target_id text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_logs_created_idx on public.admin_logs (created_at desc);

alter table public.admin_logs enable row level security;
drop policy if exists "Only admin reads audit logs" on public.admin_logs;
create policy "Only admin reads audit logs" on public.admin_logs
  for select to authenticated using (public.is_admin());
revoke insert, update, delete on public.admin_logs from authenticated;
grant select on public.admin_logs to authenticated;

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('user', 'post', 'reel', 'comment', 'product', 'service', 'job', 'message')),
  target_id text not null check (char_length(target_id) between 1 and 120),
  reported_user_id uuid references public.profiles(id) on delete set null,
  reason text not null check (char_length(reason) between 3 and 500),
  status text not null default 'open' check (status in ('open', 'reviewed', 'resolved', 'dismissed')),
  resolution_note text not null default '',
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists reports_status_created_idx on public.reports (status, created_at desc);

alter table public.reports enable row level security;
drop policy if exists "Users create own reports" on public.reports;
create policy "Users create own reports" on public.reports
  for insert to authenticated with check (auth.uid() = reporter_id);
drop policy if exists "Admin or reporter reads reports" on public.reports;
create policy "Admin or reporter reads reports" on public.reports
  for select to authenticated using (public.is_admin() or auth.uid() = reporter_id);
drop policy if exists "Only admin updates reports" on public.reports;
create policy "Only admin updates reports" on public.reports
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert on public.reports to authenticated;
grant update on public.reports to authenticated;

-- 8. Marketplace (Daraz-style) — Admin-only publishing!
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 140),
  description text not null check (char_length(description) between 1 and 4000),
  category text not null default 'Other',
  subcategory text not null default '',
  images text[] not null default '{}',
  video_url text,
  price numeric(12, 2) not null check (price >= 0),
  discount_price numeric(12, 2) check (discount_price is null or (discount_price >= 0 and discount_price <= price)),
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  condition text not null default 'new' check (condition in ('new', 'used', 'refurbished')),
  brand text not null default '',
  sku text not null default '',
  variations jsonb not null default '[]'::jsonb,
  sizes text[] not null default '{}',
  colors text[] not null default '{}',
  delivery_charges numeric(12, 2) not null default 0 check (delivery_charges >= 0),
  return_policy text not null default '7-day easy return',
  specifications jsonb not null default '{}'::jsonb,
  location text not null default '',
  city text not null default 'Lahore',
  availability_status text not null default 'in_stock'
    check (availability_status in ('in_stock', 'out_of_stock', 'pre_order', 'discontinued')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists products_city_category_idx on public.products (city, category, created_at desc);

alter table public.products enable row level security;
drop policy if exists "Products are publicly readable" on public.products;
create policy "Products are publicly readable" on public.products for select using (true);
drop policy if exists "Only admin creates products" on public.products;
create policy "Only admin creates products" on public.products
  for insert to authenticated with check (public.is_admin() and auth.uid() = owner);
drop policy if exists "Only admin edits products" on public.products;
create policy "Only admin edits products" on public.products
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "Only admin deletes products" on public.products;
create policy "Only admin deletes products" on public.products
  for delete to authenticated using (public.is_admin());
grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;

create table if not exists public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  quantity integer not null default 1 check (quantity between 1 and 99),
  selected_size text not null default '',
  selected_color text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, product_id, selected_size, selected_color)
);
alter table public.carts enable row level security;
drop policy if exists "Users manage own cart" on public.carts;
create policy "Users manage own cart" on public.carts
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.carts to authenticated;

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique default ('TQ-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in (
    'pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned'
  )),
  subtotal numeric(12, 2) not null check (subtotal >= 0),
  delivery_total numeric(12, 2) not null default 0 check (delivery_total >= 0),
  total numeric(12, 2) not null check (total >= 0),
  shipping_name text not null check (char_length(shipping_name) between 2 and 100),
  shipping_phone text not null check (char_length(shipping_phone) between 7 and 30),
  shipping_address text not null check (char_length(shipping_address) between 5 and 500),
  shipping_city text not null check (char_length(shipping_city) between 2 and 80),
  payment_method text not null default 'cod' check (payment_method in ('cod', 'bank_transfer')),
  notes text not null default '' check (char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists orders_user_created_idx on public.orders (user_id, created_at desc);

alter table public.orders enable row level security;
drop policy if exists "Users read own orders or admin" on public.orders;
create policy "Users read own orders or admin" on public.orders
  for select to authenticated using (auth.uid() = user_id or public.is_admin());
revoke insert, update, delete on public.orders from authenticated;
grant select on public.orders to authenticated;

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  product_image text,
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  quantity integer not null check (quantity >= 1),
  selected_size text not null default '',
  selected_color text not null default '',
  delivery_charges numeric(12, 2) not null default 0 check (delivery_charges >= 0)
);
alter table public.order_items enable row level security;
drop policy if exists "Users read own order items or admin" on public.order_items;
create policy "Users read own order items or admin" on public.order_items
  for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.is_admin())));
revoke insert, update, delete on public.order_items from authenticated;
grant select on public.order_items to authenticated;

create table if not exists public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  review_text text not null default '' check (char_length(review_text) <= 1000),
  created_at timestamptz not null default now(),
  unique (product_id, user_id)
);
alter table public.product_reviews enable row level security;
drop policy if exists "Reviews are readable" on public.product_reviews;
create policy "Reviews are readable" on public.product_reviews for select using (true);
drop policy if exists "Users write own reviews" on public.product_reviews;
create policy "Users write own reviews" on public.product_reviews
  for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users edit own reviews" on public.product_reviews;
create policy "Users edit own reviews" on public.product_reviews
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users or admin delete reviews" on public.product_reviews;
create policy "Users or admin delete reviews" on public.product_reviews
  for delete to authenticated using (auth.uid() = user_id or public.is_admin());
grant select on public.product_reviews to anon, authenticated;
grant insert, update, delete on public.product_reviews to authenticated;

create or replace function public.place_order(
  ship_name text,
  ship_phone text,
  ship_address text,
  ship_city text,
  pay_method text default 'cod',
  order_notes text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  me uuid := auth.uid();
  rec record;
  calc_subtotal numeric(12, 2) := 0;
  calc_delivery numeric(12, 2) := 0;
  new_order_id uuid;
  unit numeric(12, 2);
  item_count integer := 0;
begin
  if me is null then raise exception 'Authentication is required'; end if;
  if char_length(btrim(coalesce(ship_name, ''))) < 2 then raise exception 'Recipient name is required'; end if;
  if char_length(btrim(coalesce(ship_phone, ''))) < 7 then raise exception 'Valid phone number is required'; end if;
  if char_length(btrim(coalesce(ship_address, ''))) < 5 then raise exception 'Delivery address is required'; end if;
  if char_length(btrim(coalesce(ship_city, ''))) < 2 then raise exception 'City is required'; end if;
  if pay_method not in ('cod', 'bank_transfer') then raise exception 'Invalid payment method'; end if;

  for rec in
    select c.id as cart_id, c.quantity, c.selected_size, c.selected_color, p.*
    from public.carts c
    join public.products p on p.id = c.product_id
    where c.user_id = me
    for update of p
  loop
    item_count := item_count + 1;
    if rec.availability_status = 'discontinued' or rec.availability_status = 'out_of_stock' then
      raise exception 'Product "%" is currently unavailable', rec.name;
    end if;
    if rec.availability_status = 'in_stock' and rec.stock_quantity < rec.quantity then
      raise exception 'Insufficient stock for "%". Available: %', rec.name, rec.stock_quantity;
    end if;
    unit := coalesce(rec.discount_price, rec.price);
    calc_subtotal := calc_subtotal + (unit * rec.quantity);
    calc_delivery := calc_delivery + rec.delivery_charges;
  end loop;

  if item_count = 0 then raise exception 'Your cart is empty'; end if;

  insert into public.orders (
    user_id, status, subtotal, delivery_total, total,
    shipping_name, shipping_phone, shipping_address, shipping_city, payment_method, notes
  )
  values (
    me, 'pending', calc_subtotal, calc_delivery, calc_subtotal + calc_delivery,
    btrim(ship_name), btrim(ship_phone), btrim(ship_address), btrim(ship_city), pay_method, left(coalesce(order_notes, ''), 500)
  )
  returning id into new_order_id;

  for rec in
    select c.quantity, c.selected_size, c.selected_color, p.*
    from public.carts c
    join public.products p on p.id = c.product_id
    where c.user_id = me
  loop
    unit := coalesce(rec.discount_price, rec.price);
    insert into public.order_items (
      order_id, product_id, product_name, product_image, unit_price, quantity,
      selected_size, selected_color, delivery_charges
    )
    values (
      new_order_id, rec.id, rec.name, rec.images[1], unit, rec.quantity,
      rec.selected_size, rec.selected_color, rec.delivery_charges
    );
    if rec.availability_status = 'in_stock' then
      update public.products
      set stock_quantity = greatest(0, stock_quantity - rec.quantity),
          availability_status = case when stock_quantity - rec.quantity <= 0 then 'out_of_stock' else availability_status end,
          updated_at = now()
      where id = rec.id;
    end if;
  end loop;

  delete from public.carts where user_id = me;
  perform public.notify_user(
    me, null, 'order_update',
    'Order placed successfully',
    'Your order is pending confirmation.',
    'order', new_order_id::text
  );
  return new_order_id;
end;
$$;
revoke all on function public.place_order(text, text, text, text, text, text) from public;
grant execute on function public.place_order(text, text, text, text, text, text) to authenticated;

create or replace function public.cancel_own_order(target_order uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare ord record; item record;
begin
  select * into ord from public.orders where id = target_order and user_id = auth.uid() for update;
  if not found then raise exception 'Order not found'; end if;
  if ord.status not in ('pending', 'confirmed') then
    raise exception 'Only pending or confirmed orders can be cancelled';
  end if;
  update public.orders set status = 'cancelled', updated_at = now() where id = target_order;
  for item in select product_id, quantity from public.order_items where order_id = target_order and product_id is not null loop
    update public.products
    set stock_quantity = stock_quantity + item.quantity,
        availability_status = case when availability_status = 'out_of_stock' then 'in_stock' else availability_status end,
        updated_at = now()
    where id = item.product_id;
  end loop;
  perform public.notify_user(
    ord.user_id, null, 'order_update',
    'Order ' || ord.order_number || ' cancelled',
    'Stock has been restored.', 'order', target_order::text
  );
end;
$$;
revoke all on function public.cancel_own_order(uuid) from public;
grant execute on function public.cancel_own_order(uuid) to authenticated;

create or replace function public.admin_update_order_status(target_order uuid, new_status text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare ord record; item record;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if new_status not in ('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned') then
    raise exception 'Invalid order status';
  end if;
  select * into ord from public.orders where id = target_order for update;
  if not found then raise exception 'Order not found'; end if;
  update public.orders set status = new_status, updated_at = now() where id = target_order;

  if new_status in ('cancelled', 'returned') and ord.status not in ('cancelled', 'returned') then
    for item in select product_id, quantity from public.order_items where order_id = target_order and product_id is not null loop
      update public.products
      set stock_quantity = stock_quantity + item.quantity,
          availability_status = case when availability_status = 'out_of_stock' then 'in_stock' else availability_status end,
          updated_at = now()
      where id = item.product_id;
    end loop;
  end if;

  insert into public.admin_logs (admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'update_order_status', 'order', target_order::text,
    jsonb_build_object('from', ord.status, 'to', new_status, 'order_number', ord.order_number));

  perform public.notify_user(
    ord.user_id, null, 'order_update',
    'Order ' || ord.order_number || ' is now ' || new_status,
    '', 'order', target_order::text
  );
end;
$$;
revoke all on function public.admin_update_order_status(uuid, text) from public;
grant execute on function public.admin_update_order_status(uuid, text) to authenticated;

-- 9. Services Catalog & Booking System — Admin-only publishing!
create table if not exists public.services_catalog (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 140),
  description text not null check (char_length(description) between 1 and 4000),
  category text not null default 'Other',
  images text[] not null default '{}',
  video_url text,
  price numeric(12, 2) not null check (price >= 0),
  pricing_type text not null default 'fixed' check (pricing_type in ('fixed', 'hourly', 'daily', 'custom')),
  duration_minutes integer not null default 60 check (duration_minutes >= 15),
  available_dates text[] not null default '{}',
  available_times text[] not null default '{}',
  location text not null default '',
  city text not null default 'Lahore',
  delivery_method text not null default 'onsite' check (delivery_method in ('onsite', 'remote', 'both')),
  requirements text not null default '',
  terms text not null default '',
  availability_status text not null default 'available'
    check (availability_status in ('available', 'busy', 'unavailable')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists services_catalog_city_category_idx on public.services_catalog (city, category, created_at desc);

alter table public.services_catalog enable row level security;
drop policy if exists "Services catalog readable" on public.services_catalog;
create policy "Services catalog readable" on public.services_catalog for select using (true);
drop policy if exists "Only admin creates services" on public.services_catalog;
create policy "Only admin creates services" on public.services_catalog
  for insert to authenticated with check (public.is_admin() and auth.uid() = owner);
drop policy if exists "Only admin edits services" on public.services_catalog;
create policy "Only admin edits services" on public.services_catalog
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "Only admin deletes services" on public.services_catalog;
create policy "Only admin deletes services" on public.services_catalog
  for delete to authenticated using (public.is_admin());
grant select on public.services_catalog to anon, authenticated;
grant insert, update, delete on public.services_catalog to authenticated;

create table if not exists public.service_bookings (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services_catalog(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  booking_date text not null check (char_length(booking_date) between 4 and 40),
  booking_time text not null check (char_length(booking_time) between 2 and 40),
  customer_name text not null check (char_length(customer_name) between 2 and 100),
  customer_phone text not null check (char_length(customer_phone) between 7 and 30),
  customer_city text not null default '',
  notes text not null default '' check (char_length(notes) <= 1000),
  status text not null default 'pending' check (status in (
    'pending', 'accepted', 'rejected', 'rescheduled', 'completed', 'cancelled'
  )),
  admin_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists service_bookings_user_idx on public.service_bookings (user_id, created_at desc);

alter table public.service_bookings enable row level security;
drop policy if exists "Users read own bookings or admin" on public.service_bookings;
create policy "Users read own bookings or admin" on public.service_bookings
  for select to authenticated using (auth.uid() = user_id or public.is_admin());
drop policy if exists "Users create own bookings" on public.service_bookings;
create policy "Users create own bookings" on public.service_bookings
  for insert to authenticated
  with check (
    auth.uid() = user_id
    and status = 'pending'
    and exists (
      select 1 from public.services_catalog s
      where s.id = service_id and s.availability_status = 'available'
    )
  );
revoke update, delete on public.service_bookings from authenticated;
grant select, insert on public.service_bookings to authenticated;

create or replace function public.cancel_own_booking(target_booking uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare bk record;
begin
  select * into bk from public.service_bookings where id = target_booking and user_id = auth.uid() for update;
  if not found then raise exception 'Booking not found'; end if;
  if bk.status not in ('pending', 'accepted', 'rescheduled') then
    raise exception 'This booking cannot be cancelled';
  end if;
  update public.service_bookings set status = 'cancelled', updated_at = now() where id = target_booking;
end;
$$;
revoke all on function public.cancel_own_booking(uuid) from public;
grant execute on function public.cancel_own_booking(uuid) to authenticated;

create or replace function public.admin_update_booking(
  target_booking uuid,
  new_status text,
  new_date text default null,
  new_time text default null,
  note text default ''
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare bk record; svc_title text;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if new_status not in ('pending', 'accepted', 'rejected', 'rescheduled', 'completed', 'cancelled') then
    raise exception 'Invalid booking status';
  end if;
  select * into bk from public.service_bookings where id = target_booking for update;
  if not found then raise exception 'Booking not found'; end if;
  select title into svc_title from public.services_catalog where id = bk.service_id;

  update public.service_bookings
  set status = new_status,
      booking_date = coalesce(nullif(btrim(new_date), ''), booking_date),
      booking_time = coalesce(nullif(btrim(new_time), ''), booking_time),
      admin_note = left(coalesce(note, ''), 500),
      updated_at = now()
  where id = target_booking;

  insert into public.admin_logs (admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'update_booking', 'booking', target_booking::text,
    jsonb_build_object('from', bk.status, 'to', new_status, 'service', svc_title));

  perform public.notify_user(
    bk.user_id, null, 'booking_update',
    'Booking ' || new_status || ': ' || coalesce(svc_title, 'Service'),
    left(coalesce(note, ''), 160), 'booking', target_booking::text
  );
end;
$$;
revoke all on function public.admin_update_booking(uuid, text, text, text, text) from public;
grant execute on function public.admin_update_booking(uuid, text, text, text, text) to authenticated;

-- 10. Jobs Portal & Applications — Admin-only job publishing!
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 140),
  company_name text not null check (char_length(company_name) between 2 and 120),
  company_logo text,
  description text not null check (char_length(description) between 1 and 5000),
  category text not null default 'Technology',
  employment_type text not null default 'full_time'
    check (employment_type in ('full_time', 'part_time', 'contract', 'internship', 'freelance')),
  experience_level text not null default '',
  required_skills text[] not null default '{}',
  education_level text not null default '',
  salary_min numeric(12, 2) check (salary_min is null or salary_min >= 0),
  salary_max numeric(12, 2) check (salary_max is null or salary_max >= 0),
  salary_currency text not null default 'PKR',
  location text not null default '',
  city text not null default 'Remote',
  work_mode text not null default 'remote' check (work_mode in ('remote', 'onsite', 'hybrid')),
  application_deadline text not null default '',
  vacancies integer not null default 1 check (vacancies >= 1),
  responsibilities text not null default '',
  qualifications text not null default '',
  benefits text not null default '',
  application_instructions text not null default '',
  attachments text[] not null default '{}',
  status text not null default 'open' check (status in ('open', 'closed', 'draft')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jobs_status_created_idx on public.jobs (status, created_at desc);

alter table public.jobs enable row level security;
drop policy if exists "Open jobs are readable" on public.jobs;
create policy "Open jobs are readable" on public.jobs
  for select using (status = 'open' or public.is_admin());
drop policy if exists "Only admin creates jobs" on public.jobs;
create policy "Only admin creates jobs" on public.jobs
  for insert to authenticated with check (public.is_admin() and auth.uid() = owner);
drop policy if exists "Only admin edits jobs" on public.jobs;
create policy "Only admin edits jobs" on public.jobs
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "Only admin deletes jobs" on public.jobs;
create policy "Only admin deletes jobs" on public.jobs
  for delete to authenticated using (public.is_admin());
grant select on public.jobs to anon, authenticated;
grant insert, update, delete on public.jobs to authenticated;

create table if not exists public.job_applications (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 120),
  email text not null check (char_length(email) between 5 and 200),
  phone text not null check (char_length(phone) between 7 and 30),
  city text not null default '',
  education text not null default '',
  current_position text not null default '',
  experience text not null default '',
  skills text not null default '',
  portfolio_url text not null default '',
  linkedin_url text not null default '',
  github_url text not null default '',
  additional_info text not null default '' check (char_length(additional_info) <= 2000),
  consent_given boolean not null check (consent_given = true),
  status text not null default 'submitted' check (status in (
    'submitted', 'under_review', 'shortlisted', 'interview', 'accepted', 'rejected'
  )),
  admin_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_id, user_id)
);
alter table public.job_applications enable row level security;
drop policy if exists "Users read own applications or admin" on public.job_applications;
create policy "Users read own applications or admin" on public.job_applications
  for select to authenticated using (auth.uid() = user_id or public.is_admin());
drop policy if exists "Users submit own applications" on public.job_applications;
create policy "Users submit own applications" on public.job_applications
  for insert to authenticated
  with check (
    auth.uid() = user_id
    and status = 'submitted'
    and consent_given = true
    and exists (select 1 from public.jobs j where j.id = job_id and j.status = 'open')
  );
revoke update, delete on public.job_applications from authenticated;
grant select, insert on public.job_applications to authenticated;

create or replace function public.admin_update_application_status(
  target_application uuid,
  new_status text,
  note text default ''
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare app record; job_title text;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if new_status not in ('submitted', 'under_review', 'shortlisted', 'interview', 'accepted', 'rejected') then
    raise exception 'Invalid application status';
  end if;
  select * into app from public.job_applications where id = target_application for update;
  if not found then raise exception 'Application not found'; end if;
  select title into job_title from public.jobs where id = app.job_id;

  update public.job_applications
  set status = new_status, admin_note = left(coalesce(note, ''), 500), updated_at = now()
  where id = target_application;

  insert into public.admin_logs (admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'update_application_status', 'job_application', target_application::text,
    jsonb_build_object('from', app.status, 'to', new_status, 'job', job_title));

  perform public.notify_user(
    app.user_id, null, 'application_update',
    'Application update: ' || coalesce(job_title, 'Job'),
    'Status is now ' || replace(new_status, '_', ' ') || '.',
    'application', target_application::text
  );
end;
$$;
revoke all on function public.admin_update_application_status(uuid, text, text) from public;
grant execute on function public.admin_update_application_status(uuid, text, text) to authenticated;

-- 11. Extend saved_items to support Post, Reel, Product, Service, Job
alter table public.saved_items
  add column if not exists product_id uuid references public.products(id) on delete cascade,
  add column if not exists service_id uuid references public.services_catalog(id) on delete cascade,
  add column if not exists job_id uuid references public.jobs(id) on delete cascade;

alter table public.saved_items drop constraint if exists saved_items_check;
alter table public.saved_items add constraint saved_items_check
  check (num_nonnulls(post_id, listing_id, product_id, service_id, job_id) = 1);

create unique index if not exists saved_items_product_unique
  on public.saved_items (user_id, product_id) where product_id is not null;
create unique index if not exists saved_items_service_unique
  on public.saved_items (user_id, service_id) where service_id is not null;
create unique index if not exists saved_items_job_unique
  on public.saved_items (user_id, job_id) where job_id is not null;

-- 12. Admin Dashboard RPCs (NO unrestricted private DM reading!)
create or replace function public.admin_get_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  return jsonb_build_object(
    'total_users', (select count(*) from public.profiles),
    'suspended_users', (select count(*) from public.profiles where account_status = 'suspended'),
    'total_posts', (select count(*) from public.posts where media_type <> 'video'),
    'total_reels', (select count(*) from public.posts where media_type = 'video' and media_url is not null),
    'total_views', (select coalesce(sum(view_count), 0) from public.posts),
    'total_likes', (select count(*) from public.post_likes),
    'total_comments', (select count(*) from public.post_comments),
    'total_products', (select count(*) from public.products),
    'total_services', (select count(*) from public.services_catalog),
    'total_orders', (select count(*) from public.orders),
    'total_revenue', (select coalesce(sum(total), 0) from public.orders where status not in ('cancelled', 'returned')),
    'total_bookings', (select count(*) from public.service_bookings),
    'total_jobs', (select count(*) from public.jobs),
    'total_applications', (select count(*) from public.job_applications),
    'open_reports', (select count(*) from public.reports where status = 'open'),
    'message_reports', (select count(*) from public.message_reports),
    'total_conversations', (select count(*) from public.conversations),
    'total_messages', (select count(*) from public.messages)
  );
end;
$$;
revoke all on function public.admin_get_overview() from public;
grant execute on function public.admin_get_overview() to authenticated;

create or replace function public.admin_set_user_status(target_user uuid, new_status text, reason text default '')
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if new_status not in ('active', 'suspended') then raise exception 'Invalid status'; end if;
  if target_user = auth.uid() then raise exception 'Cannot suspend the administrator account'; end if;
  update public.profiles set account_status = new_status, updated_at = now() where id = target_user;
  if not found then raise exception 'User not found'; end if;
  insert into public.admin_logs (admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'set_user_status', 'user', target_user::text,
    jsonb_build_object('status', new_status, 'reason', left(coalesce(reason, ''), 300)));
end;
$$;
revoke all on function public.admin_set_user_status(uuid, text, text) from public;
grant execute on function public.admin_set_user_status(uuid, text, text) to authenticated;

create or replace function public.admin_delete_content(target_type text, target_id uuid, reason text default '')
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if target_type = 'post' then
    delete from public.posts where id = target_id;
  elsif target_type = 'comment' then
    delete from public.post_comments where id = target_id;
  elsif target_type = 'product' then
    delete from public.products where id = target_id;
  elsif target_type = 'service' then
    delete from public.services_catalog where id = target_id;
  elsif target_type = 'job' then
    delete from public.jobs where id = target_id;
  else
    raise exception 'Unsupported content type';
  end if;
  if not found then raise exception 'Content item not found'; end if;
  insert into public.admin_logs (admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'delete_content', target_type, target_id::text,
    jsonb_build_object('reason', left(coalesce(reason, ''), 300)));
end;
$$;
revoke all on function public.admin_delete_content(text, uuid, text) from public;
grant execute on function public.admin_delete_content(text, uuid, text) to authenticated;

create or replace function public.admin_review_report(target_report uuid, new_status text, note text default '')
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if new_status not in ('open', 'reviewed', 'resolved', 'dismissed') then
    raise exception 'Invalid report status';
  end if;
  update public.reports
  set status = new_status,
      resolution_note = left(coalesce(note, ''), 500),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = target_report;
  if not found then raise exception 'Report not found'; end if;
  insert into public.admin_logs (admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'review_report', 'report', target_report::text,
    jsonb_build_object('status', new_status, 'note', left(coalesce(note, ''), 300)));
end;
$$;
revoke all on function public.admin_review_report(uuid, text, text) from public;
grant execute on function public.admin_review_report(uuid, text, text) to authenticated;

-- Admin can read message_reports (abuse report metadata, NOT unrestricted private chats)
drop policy if exists "Admin reads message reports" on public.message_reports;
create policy "Admin reads message reports" on public.message_reports
  for select to authenticated using (public.is_admin() or auth.uid() = reporter_id);
grant select on public.message_reports to authenticated;

-- Moderators may inspect a single message only after a participant reports it.
create or replace function public.admin_get_reported_message(target_report uuid)
returns table (message_id uuid, sender_name text, message_type text, content text, created_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  v_message_id uuid;
  v_sender_name text;
  v_message_type text;
  v_content text;
  v_created_at timestamptz;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select m.id, coalesce(p.name, 'Member'), m.message_type, m.content, m.created_at
  into v_message_id, v_sender_name, v_message_type, v_content, v_created_at
  from public.message_reports mr
  join public.messages m on m.id = mr.message_id
  left join public.profiles p on p.id = m.sender
  where mr.id = target_report;
  if not found then raise exception 'Reported message is unavailable'; end if;

  insert into public.admin_logs (admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'review_reported_message', 'message_report', target_report::text,
    jsonb_build_object('message_id', v_message_id));
  return query select v_message_id, v_sender_name, v_message_type, v_content, v_created_at;
end;
$$;
revoke all on function public.admin_get_reported_message(uuid) from public;
grant execute on function public.admin_get_reported_message(uuid) to authenticated;

-- 13. Catalog Storage Bucket (Admin-only uploads for products/services/jobs)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'trelqo-catalog',
  'trelqo-catalog',
  true,
  52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'application/pdf']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 52428800,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Catalog media is public" on storage.objects;
create policy "Catalog media is public" on storage.objects
  for select using (bucket_id = 'trelqo-catalog');
drop policy if exists "Only admin uploads catalog media" on storage.objects;
create policy "Only admin uploads catalog media" on storage.objects
  for insert to authenticated with check (bucket_id = 'trelqo-catalog' and public.is_admin());
drop policy if exists "Only admin updates catalog media" on storage.objects;
create policy "Only admin updates catalog media" on storage.objects
  for update to authenticated using (bucket_id = 'trelqo-catalog' and public.is_admin());
drop policy if exists "Only admin deletes catalog media" on storage.objects;
create policy "Only admin deletes catalog media" on storage.objects
  for delete to authenticated using (bucket_id = 'trelqo-catalog' and public.is_admin());

-- 14. Realtime publication entries for new live tables
do $$
declare tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array array[
      'notifications', 'follow_requests', 'post_likes', 'post_comments',
      'orders', 'service_bookings', 'job_applications',
      'profiles', 'posts', 'reports', 'message_reports'
    ] loop
      begin
        if not exists (
          select 1 from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = tbl
        ) then
          execute format('alter publication supabase_realtime add table public.%I', tbl);
        end if;
      exception when insufficient_privilege then
        raise warning 'Could not add public.% to supabase_realtime; add it manually in Database > Publications.', tbl;
      end;
    end loop;
  end if;
end;
$$;

notify pgrst, 'reload schema';
