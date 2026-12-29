begin;
-- Only approved business accounts can add new listings. Existing listings stay.
create or replace function public.require_business_approval()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  if auth.uid() is null or public.has_permission('approvals') then return new; end if;
  if not exists(select 1 from business_accounts where user_id=auth.uid() and status='approved' and tg_argv[0]=any(activities)) then
    raise exception 'Apply from "Become a Seller" first. You can add this listing after admin approval.' using errcode='42501';
  end if;
  return new;
end $$;
do $$ declare t record; begin
  for t in select * from (values ('products','seller'),('services_catalog','provider'),('jobs','employer')) v(name,activity) loop
    execute format('drop trigger if exists business_approval on public.%I', t.name);
    execute format('create trigger business_approval before insert on public.%I for each row execute function public.require_business_approval(%L)', t.name, t.activity);
  end loop;
end $$;
commit;
