begin;
-- New order: tell only the seller of each ordered product, plus admins.
create or replace function public.notify_seller_of_order()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare seller uuid; o record; line text;
begin
  select owner into seller from products where id = new.product_id;
  select order_number, user_id into o from orders where id = new.order_id;
  line := left(o.order_number || ': ' || new.product_name || ' x' || new.quantity, 500);

  insert into notifications(user_id, actor_id, kind, title, body, target_type, target_id)
  select seller, o.user_id, 'order_update', 'New order', line, 'products', new.order_id::text
  where seller is not null and seller <> o.user_id
    and not exists (select 1 from notifications n where n.user_id = seller and n.title = 'New order' and n.target_id = new.order_id::text);

  insert into notifications(user_id, actor_id, kind, title, body, target_type, target_id)
  select p.id, o.user_id, 'system', 'New order', line, 'admin_review', new.order_id::text
  from profiles p
  where p.id in (select public.admin_recipients()) and p.id <> o.user_id
    and not exists (select 1 from notifications n where n.user_id = p.id and n.title = 'New order' and n.target_id = new.order_id::text);
  return new;
end $$;
drop trigger if exists seller_order_notification on public.order_items;
create trigger seller_order_notification after insert on public.order_items
  for each row execute function public.notify_seller_of_order();

-- Sellers no longer need a business account to see and manage their own orders.
do $$ declare f text; def text; begin
  foreach f in array array['public.my_sales()', 'public.seller_update_order(uuid,text)'] loop
    def := pg_get_functiondef(f::regprocedure);
    execute replace(def, 'public.is_business()', 'public.is_active_user()');
  end loop;
end $$;
notify pgrst, 'reload schema';
commit;
