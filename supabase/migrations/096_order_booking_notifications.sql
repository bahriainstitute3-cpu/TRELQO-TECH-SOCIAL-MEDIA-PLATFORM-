begin;
-- Seller hears about a new order (once per order).
create or replace function public.notify_seller_of_order()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  insert into notifications(user_id, kind, title, body, target_type, target_id)
  select p.owner, 'order_update', 'New order', left(new.product_name || ' x' || new.quantity, 500), 'products', new.order_id::text
  from products p where p.id = new.product_id
    and not exists (select 1 from notifications n where n.user_id = p.owner and n.title = 'New order' and n.target_id = new.order_id::text);
  return new;
end $$;
drop trigger if exists seller_order_notification on public.order_items;
create trigger seller_order_notification after insert on public.order_items
  for each row execute function public.notify_seller_of_order();

-- Service provider hears about a new booking.
create or replace function public.notify_provider_of_booking()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  insert into notifications(user_id, kind, title, body, target_type, target_id)
  select s.owner, 'booking_update', 'New service booking',
    left(new.customer_name || ' booked ' || s.title || ' on ' || new.booking_date, 500), 'services_catalog', new.id::text
  from services_catalog s where s.id = new.service_id;
  return new;
end $$;
drop trigger if exists provider_booking_notification on public.service_bookings;
create trigger provider_booking_notification after insert on public.service_bookings
  for each row execute function public.notify_provider_of_booking();
commit;
