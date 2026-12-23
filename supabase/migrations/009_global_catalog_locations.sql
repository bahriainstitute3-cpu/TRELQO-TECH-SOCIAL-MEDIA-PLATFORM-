begin;

alter table public.products
  add column if not exists country text not null default 'Pakistan';
alter table public.services_catalog
  add column if not exists country text not null default 'Pakistan';

create index if not exists products_country_city_available_idx
  on public.products (lower(country), lower(city), availability_status, created_at desc);
create index if not exists services_catalog_country_city_available_idx
  on public.services_catalog (lower(country), lower(city), availability_status, created_at desc);

alter table public.orders
  drop constraint if exists orders_shipping_city_check,
  add constraint orders_shipping_city_check check (char_length(shipping_city) between 2 and 160);

notify pgrst, 'reload schema';
commit;
