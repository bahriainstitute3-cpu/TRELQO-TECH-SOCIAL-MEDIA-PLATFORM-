begin;

-- Let members manage only their own catalog rows. Keep the existing admin
-- moderation path intact and retain the established products/services tables.
drop policy if exists "Only admin creates products" on public.products;
drop policy if exists "Only admin edits products" on public.products;
drop policy if exists "Only admin deletes products" on public.products;
create policy products_owner_insert on public.products for insert to authenticated
  with check (owner = auth.uid() and public.is_active_user());
create policy products_owner_update on public.products for update to authenticated
  using ((owner = auth.uid() and public.is_active_user()) or public.is_admin())
  with check ((owner = auth.uid() and public.is_active_user()) or public.is_admin());
create policy products_owner_delete on public.products for delete to authenticated
  using ((owner = auth.uid() and public.is_active_user()) or public.is_admin());

drop policy if exists "Only admin creates services" on public.services_catalog;
drop policy if exists "Only admin edits services" on public.services_catalog;
drop policy if exists "Only admin deletes services" on public.services_catalog;
create policy services_owner_insert on public.services_catalog for insert to authenticated
  with check (owner = auth.uid() and public.is_active_user());
create policy services_owner_update on public.services_catalog for update to authenticated
  using ((owner = auth.uid() and public.is_active_user()) or public.is_admin())
  with check ((owner = auth.uid() and public.is_active_user()) or public.is_admin());
create policy services_owner_delete on public.services_catalog for delete to authenticated
  using ((owner = auth.uid() and public.is_active_user()) or public.is_admin());

-- Give catalog media an owner-scoped storage path. Legacy admin media at the
-- old products/<file> and services/<file> paths remains readable/removable by admin.
drop policy if exists "Only admin uploads catalog media" on storage.objects;
create policy catalog_owner_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'trelqo-catalog' and (
    public.is_admin() or ((storage.foldername(name))[1] in ('products', 'services')
      and (storage.foldername(name))[2] = auth.uid()::text)
  ));
drop policy if exists "Only admin updates catalog media" on storage.objects;
create policy catalog_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'trelqo-catalog' and (
    public.is_admin() or ((storage.foldername(name))[1] in ('products', 'services')
      and (storage.foldername(name))[2] = auth.uid()::text)
  )) with check (bucket_id = 'trelqo-catalog' and (
    public.is_admin() or ((storage.foldername(name))[1] in ('products', 'services')
      and (storage.foldername(name))[2] = auth.uid()::text)
  ));
drop policy if exists "Only admin deletes catalog media" on storage.objects;
create policy catalog_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'trelqo-catalog' and (
    public.is_admin() or ((storage.foldername(name))[1] in ('products', 'services')
      and (storage.foldername(name))[2] = auth.uid()::text)
  ));

-- Seller offers and service quotations are participant-only records. Mutations
-- go through definer RPCs so users cannot forge the other party or status.
create table if not exists public.marketplace_offers (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  counter_amount numeric(12,2) check (counter_amount is null or counter_amount > 0),
  message text not null default '' check (char_length(message) <= 1000),
  seller_message text not null default '' check (char_length(seller_message) <= 1000),
  status text not null default 'pending' check (status in ('pending','accepted','rejected','countered','cancelled','expired')),
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (buyer_id <> seller_id)
);
create index if not exists marketplace_offers_buyer_idx on public.marketplace_offers(buyer_id, created_at desc);
create index if not exists marketplace_offers_seller_idx on public.marketplace_offers(seller_id, created_at desc);
alter table public.marketplace_offers enable row level security;
revoke all on public.marketplace_offers from public, anon, authenticated;
grant select on public.marketplace_offers to authenticated;
create policy marketplace_offers_participant_read on public.marketplace_offers for select to authenticated
  using (buyer_id = auth.uid() or seller_id = auth.uid());

create or replace function public.create_marketplace_offer(target_product uuid, offer_amount numeric, offer_message text default '')
returns uuid language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare p public.products%rowtype;
declare offer_id uuid;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
  select * into p from public.products where id=target_product for share;
  if not found or p.availability_status in ('out_of_stock','discontinued') then raise exception 'Product is unavailable'; end if;
  if p.owner=auth.uid() then raise exception 'You cannot offer on your own product'; end if;
  if offer_amount is null or offer_amount <= 0 or offer_amount > 999999999 then raise exception 'Enter a valid offer amount'; end if;
  if char_length(coalesce(offer_message,'')) > 1000 then raise exception 'Offer message is too long'; end if;
  if (select count(*) from public.marketplace_offers where buyer_id=auth.uid() and created_at>now()-interval '1 hour') >= 10 then
    raise exception 'Too many offers. Try again later.';
  end if;
  insert into public.marketplace_offers(product_id,buyer_id,seller_id,amount,message)
    values(target_product,auth.uid(),p.owner,offer_amount,btrim(coalesce(offer_message,''))) returning id into offer_id;
  perform public.notify_user(p.owner,auth.uid(),'system','New offer for ' || p.name,
    left('Offer: Rs ' || offer_amount::text || '. ' || coalesce(offer_message,''),500),'marketplace_offer',offer_id::text);
  return offer_id;
end;
$$;
revoke all on function public.create_marketplace_offer(uuid,numeric,text) from public, anon;
grant execute on function public.create_marketplace_offer(uuid,numeric,text) to authenticated;

create or replace function public.respond_marketplace_offer(target_offer uuid, action text, counter_amount numeric default null, response text default '')
returns void language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare o public.marketplace_offers%rowtype;
declare recipient uuid;
declare product_name text;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
  select * into o from public.marketplace_offers where id=target_offer for update;
  if not found then raise exception 'Offer not found'; end if;
  if o.expires_at <= now() and o.status in ('pending','countered') then
    update public.marketplace_offers set status='expired',updated_at=now() where id=o.id;
    raise exception 'This offer has expired';
  end if;
  select name into product_name from public.products where id=o.product_id;
  if auth.uid()=o.seller_id then
    if o.status <> 'pending' or action not in ('accepted','rejected','countered') then raise exception 'This offer cannot be changed by the seller'; end if;
    if action='countered' and (counter_amount is null or counter_amount <= 0) then raise exception 'Enter a valid counteroffer'; end if;
    update public.marketplace_offers set status=action,counter_amount=case when action='countered' then counter_amount else null end,
      seller_message=left(btrim(coalesce(response,'')),1000),updated_at=now() where id=o.id;
    recipient := o.buyer_id;
  elsif auth.uid()=o.buyer_id then
    if action='accepted' and o.status='countered' then
      update public.marketplace_offers set status='accepted',updated_at=now() where id=o.id;
    elsif action='cancelled' and o.status in ('pending','countered') then
      update public.marketplace_offers set status='cancelled',updated_at=now() where id=o.id;
    else raise exception 'This offer cannot be changed by the buyer'; end if;
    recipient := o.seller_id;
  else raise exception 'Offer access denied'; end if;
  perform public.notify_user(recipient,auth.uid(),'system','Offer ' || action || ': ' || coalesce(product_name,'Product'),
    left(coalesce(response,''),500),'marketplace_offer',o.id::text);
end;
$$;
revoke all on function public.respond_marketplace_offer(uuid,text,numeric,text) from public, anon;
grant execute on function public.respond_marketplace_offer(uuid,text,numeric,text) to authenticated;

create table if not exists public.service_quotes (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services_catalog(id) on delete cascade,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  provider_id uuid not null references public.profiles(id) on delete cascade,
  requirements text not null check (char_length(requirements) between 1 and 3000),
  proposed_price numeric(12,2) check (proposed_price is null or proposed_price >= 0),
  provider_message text not null default '' check (char_length(provider_message) <= 2000),
  status text not null default 'pending' check (status in ('pending','quoted','accepted','rejected','cancelled','expired')),
  expires_at timestamptz not null default (now() + interval '14 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (customer_id <> provider_id)
);
create index if not exists service_quotes_customer_idx on public.service_quotes(customer_id, created_at desc);
create index if not exists service_quotes_provider_idx on public.service_quotes(provider_id, created_at desc);
alter table public.service_quotes enable row level security;
revoke all on public.service_quotes from public, anon, authenticated;
grant select on public.service_quotes to authenticated;
create policy service_quotes_participant_read on public.service_quotes for select to authenticated
  using (customer_id = auth.uid() or provider_id = auth.uid());

drop policy if exists "Users read own bookings or admin" on public.service_bookings;
create policy service_bookings_customer_provider_read on public.service_bookings for select to authenticated
  using (user_id = auth.uid() or public.is_admin() or exists (
    select 1 from public.services_catalog s where s.id = service_id and s.owner = auth.uid()
  ));
revoke insert, update, delete on public.service_bookings from authenticated;
grant select on public.service_bookings to authenticated;

create or replace function public.request_service_booking(
  target_service uuid, requested_date text, requested_time text,
  customer_name text, customer_phone text, customer_city text default '', notes text default ''
)
returns uuid language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare svc public.services_catalog%rowtype;
declare booking_id uuid;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
  select * into svc from public.services_catalog where id = target_service for share;
  if not found or svc.availability_status <> 'available' then raise exception 'This service is not currently available'; end if;
  if svc.owner = auth.uid() then raise exception 'You cannot book your own service'; end if;
  if char_length(btrim(coalesce(customer_name,''))) not between 2 and 100
     or char_length(btrim(coalesce(customer_phone,''))) not between 7 and 30
     or char_length(btrim(coalesce(requested_date,''))) not between 4 and 40
     or char_length(btrim(coalesce(requested_time,''))) not between 2 and 40
     or char_length(coalesce(notes,'')) > 1000 then raise exception 'Booking details are invalid'; end if;
  if cardinality(svc.available_dates) > 0 and not (btrim(requested_date) = any(svc.available_dates)) then
    raise exception 'That date is not available for this service';
  end if;
  if cardinality(svc.available_times) > 0 and not (btrim(requested_time) = any(svc.available_times)) then
    raise exception 'That time is not available for this service';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(target_service::text || '|' || btrim(requested_date) || '|' || btrim(requested_time), 0));
  if exists (select 1 from public.service_bookings b where b.service_id = target_service
      and b.booking_date = btrim(requested_date) and b.booking_time = btrim(requested_time)
      and b.status in ('pending','accepted','rescheduled')) then
    raise exception 'That service time was just reserved. Choose another available slot.';
  end if;
  insert into public.service_bookings(service_id,user_id,booking_date,booking_time,customer_name,customer_phone,customer_city,notes)
  values (target_service,auth.uid(),btrim(requested_date),btrim(requested_time),btrim(customer_name),btrim(customer_phone),left(btrim(coalesce(customer_city,'')),160),btrim(coalesce(notes,'')))
  returning id into booking_id;
  perform public.notify_user(svc.owner,auth.uid(),'booking_update','New booking request: ' || svc.title,
    left(btrim(customer_name) || ' requested ' || btrim(requested_date) || ' at ' || btrim(requested_time),500),'booking',booking_id::text);
  return booking_id;
end;
$$;
revoke all on function public.request_service_booking(uuid,text,text,text,text,text,text) from public, anon;
grant execute on function public.request_service_booking(uuid,text,text,text,text,text,text) to authenticated;

create or replace function public.provider_update_service_booking(
  target_booking uuid, next_status text, suggested_date text default null,
  suggested_time text default null, provider_note text default ''
)
returns void language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare bk public.service_bookings%rowtype;
declare svc public.services_catalog%rowtype;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
  select b.* into bk from public.service_bookings b join public.services_catalog s on s.id = b.service_id
    where b.id = target_booking and s.owner = auth.uid() for update of b;
  if not found then raise exception 'Booking not found for this provider'; end if;
  select * into svc from public.services_catalog where id = bk.service_id;
  if next_status not in ('accepted','rejected','rescheduled','completed') then raise exception 'Invalid provider status'; end if;
  if next_status in ('accepted','rejected','rescheduled') and bk.status not in ('pending','rescheduled') then raise exception 'This booking is no longer awaiting a response'; end if;
  if next_status = 'completed' and bk.status not in ('accepted','rescheduled') then raise exception 'Only an accepted booking can be completed'; end if;
  if next_status = 'rescheduled' and (nullif(btrim(suggested_date),'') is null or nullif(btrim(suggested_time),'') is null) then
    raise exception 'A new date and time are required';
  end if;
  if next_status = 'rescheduled' then
    perform pg_advisory_xact_lock(hashtextextended(bk.service_id::text || '|' || btrim(suggested_date) || '|' || btrim(suggested_time),0));
    if exists(select 1 from public.service_bookings b where b.service_id=bk.service_id and b.id<>bk.id
      and b.booking_date=btrim(suggested_date) and b.booking_time=btrim(suggested_time)
      and b.status in ('pending','accepted','rescheduled')) then raise exception 'That time is already reserved'; end if;
  end if;
  update public.service_bookings set status=next_status,
    booking_date=case when next_status='rescheduled' then btrim(suggested_date) else booking_date end,
    booking_time=case when next_status='rescheduled' then btrim(suggested_time) else booking_time end,
    admin_note=left(btrim(coalesce(provider_note,'')),500),updated_at=now() where id=bk.id;
  perform public.notify_user(bk.user_id,auth.uid(),'booking_update','Booking ' || next_status || ': ' || svc.title,
    left(coalesce(provider_note,''),500),'booking',bk.id::text);
end;
$$;
revoke all on function public.provider_update_service_booking(uuid,text,text,text,text) from public, anon;
grant execute on function public.provider_update_service_booking(uuid,text,text,text,text) to authenticated;

create or replace function public.request_service_quote(target_service uuid, quote_requirements text)
returns uuid language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare svc public.services_catalog%rowtype;
declare quote_id uuid;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
  select * into svc from public.services_catalog where id=target_service;
  if not found or svc.availability_status <> 'available' then raise exception 'This service is not available for quote requests'; end if;
  if svc.owner=auth.uid() then raise exception 'You cannot request a quote from yourself'; end if;
  if char_length(btrim(coalesce(quote_requirements,''))) not between 1 and 3000 then raise exception 'Describe what you need'; end if;
  if (select count(*) from public.service_quotes where customer_id=auth.uid() and created_at>now()-interval '1 hour') >= 8 then
    raise exception 'Too many quote requests. Try again later.';
  end if;
  insert into public.service_quotes(service_id,customer_id,provider_id,requirements)
    values(target_service,auth.uid(),svc.owner,btrim(quote_requirements)) returning id into quote_id;
  perform public.notify_user(svc.owner,auth.uid(),'booking_update','New quote request: ' || svc.title,
    left(btrim(quote_requirements),500),'service_quote',quote_id::text);
  return quote_id;
end;
$$;
revoke all on function public.request_service_quote(uuid,text) from public, anon;
grant execute on function public.request_service_quote(uuid,text) to authenticated;

create or replace function public.respond_service_quote(target_quote uuid, next_status text, quoted_price numeric default null, response text default '')
returns void language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare q public.service_quotes%rowtype;
declare svc_title text;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
  select * into q from public.service_quotes where id=target_quote for update;
  if not found then raise exception 'Quote request not found'; end if;
  select title into svc_title from public.services_catalog where id=q.service_id;
  if auth.uid()=q.provider_id then
    if q.status <> 'pending' or next_status <> 'quoted' or quoted_price is null or quoted_price < 0 then
      raise exception 'Provider must send a valid quote for a pending request';
    end if;
    update public.service_quotes set status='quoted',proposed_price=quoted_price,
      provider_message=left(btrim(coalesce(response,'')),2000),updated_at=now() where id=q.id;
    perform public.notify_user(q.customer_id,auth.uid(),'booking_update','Quote received: ' || coalesce(svc_title,'Service'),
      left(coalesce(response,''),500),'service_quote',q.id::text);
  elsif auth.uid()=q.customer_id then
    if q.status <> 'quoted' or next_status not in ('accepted','rejected','cancelled') then raise exception 'This quote cannot be updated'; end if;
    update public.service_quotes set status=next_status,updated_at=now() where id=q.id;
    perform public.notify_user(q.provider_id,auth.uid(),'booking_update','Quote ' || next_status || ': ' || coalesce(svc_title,'Service'),
      left(coalesce(response,''),500),'service_quote',q.id::text);
  else raise exception 'Quote access denied'; end if;
end;
$$;
revoke all on function public.respond_service_quote(uuid,text,numeric,text) from public, anon;
grant execute on function public.respond_service_quote(uuid,text,numeric,text) to authenticated;

-- Product reviews are limited to delivered orders; the existing unique key
-- still prevents a second review by the same buyer for the same product.
drop policy if exists "Users write own reviews" on public.product_reviews;
create policy product_reviews_verified_purchase on public.product_reviews for insert to authenticated
  with check (user_id=auth.uid() and exists (
    select 1 from public.order_items oi join public.orders o on o.id=oi.order_id
    where oi.product_id=product_reviews.product_id and o.user_id=auth.uid() and o.status='delivered'
  ));
drop policy if exists "Users edit own reviews" on public.product_reviews;
create policy product_reviews_edit_verified_purchase on public.product_reviews for update to authenticated
  using (user_id=auth.uid() and exists (
    select 1 from public.order_items oi join public.orders o on o.id=oi.order_id
    where oi.product_id=product_reviews.product_id and o.user_id=auth.uid() and o.status='delivered'
  )) with check (user_id=auth.uid() and exists (
    select 1 from public.order_items oi join public.orders o on o.id=oi.order_id
    where oi.product_id=product_reviews.product_id and o.user_id=auth.uid() and o.status='delivered'
  ));

-- A service review can only be created once its linked booking is completed.
create table if not exists public.service_reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.service_bookings(id) on delete cascade,
  service_id uuid not null references public.services_catalog(id) on delete cascade,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  review_text text not null default '' check (char_length(review_text) <= 1000),
  provider_reply text not null default '' check (char_length(provider_reply) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists service_reviews_service_created_idx on public.service_reviews(service_id,created_at desc);
alter table public.service_reviews enable row level security;
revoke all on public.service_reviews from public, anon, authenticated;
grant select on public.service_reviews to anon, authenticated;
create policy service_reviews_public_read on public.service_reviews for select using (true);

create or replace function public.submit_service_review(target_booking uuid, stars integer, review_body text default '')
returns uuid language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare bk public.service_bookings%rowtype;
declare review_id uuid;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
  if stars not between 1 and 5 or char_length(coalesce(review_body,'')) > 1000 then raise exception 'Review details are invalid'; end if;
  select * into bk from public.service_bookings where id=target_booking and user_id=auth.uid() and status='completed';
  if not found then raise exception 'Only a completed service booking can be reviewed'; end if;
  insert into public.service_reviews(booking_id,service_id,customer_id,rating,review_text)
    values(bk.id,bk.service_id,auth.uid(),stars,btrim(coalesce(review_body,''))) returning id into review_id;
  return review_id;
end;
$$;
revoke all on function public.submit_service_review(uuid,integer,text) from public, anon;
grant execute on function public.submit_service_review(uuid,integer,text) to authenticated;

create or replace function public.reply_service_review(target_review uuid, reply_body text)
returns void language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
  if char_length(btrim(coalesce(reply_body,''))) not between 1 and 1000 then raise exception 'Reply must contain 1 to 1000 characters'; end if;
  update public.service_reviews r set provider_reply=btrim(reply_body),updated_at=now()
  where r.id=target_review and exists(select 1 from public.services_catalog s where s.id=r.service_id and s.owner=auth.uid());
  if not found then raise exception 'Review not found for this provider'; end if;
end;
$$;
revoke all on function public.reply_service_review(uuid,text) from public, anon;
grant execute on function public.reply_service_review(uuid,text) to authenticated;

notify pgrst, 'reload schema';
commit;
