begin;
-- One approval unlocks products, services and jobs. Safe to run with or without 089.
create or replace function public.require_business_approval()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  if auth.uid() is null or public.has_permission('approvals') then return new; end if;
  if not exists(select 1 from business_accounts where user_id=auth.uid() and status='approved') then
    raise exception 'Register in the Business section first. You can add listings after admin approval.' using errcode='42501';
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['products','services_catalog','jobs'] loop
    execute format('drop trigger if exists business_approval on public.%I', t);
    execute format('create trigger business_approval before insert on public.%I for each row execute function public.require_business_approval()', t);
  end loop;
end $$;
commit;
