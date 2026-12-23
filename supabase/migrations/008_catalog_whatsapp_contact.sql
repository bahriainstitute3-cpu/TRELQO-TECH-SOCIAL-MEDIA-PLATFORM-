begin;

alter table public.products
  add column if not exists whatsapp_phone text not null default '';
alter table public.services_catalog
  add column if not exists whatsapp_phone text not null default '';

notify pgrst, 'reload schema';
commit;
