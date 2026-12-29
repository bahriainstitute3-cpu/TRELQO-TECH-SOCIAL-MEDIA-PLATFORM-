begin;

create table if not exists public.staff_roles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  role text not null check (role in ('admin', 'moderator', 'support_manager')),
  granted_at timestamptz not null default now()
);
alter table public.staff_roles enable row level security;
revoke all on public.staff_roles from anon, authenticated; -- only the functions below touch it

create or replace function public.has_permission(perm text)
returns boolean language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select public.is_admin() or (public.is_active_user() and exists (
    select 1 from public.staff_roles s where s.user_id = auth.uid() and (
      (s.role = 'admin' and perm in ('approvals', 'reports', 'support', 'logs'))
      or (s.role = 'moderator' and perm = 'reports')
      or (s.role = 'support_manager' and perm = 'support'))));
$$;

create or replace function public.my_permissions()
returns text[] language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(p), '{}') from unnest(array['approvals', 'reports', 'support', 'logs']) p where public.has_permission(p);
$$;

create or replace function public.set_staff_role(target_email text, new_role text)
returns void language plpgsql security definer set search_path = public, auth, pg_temp set row_security = off as $$
declare target uuid;
begin
  if not public.is_admin() then raise exception 'Super Admin only' using errcode = '42501'; end if;
  select id into target from auth.users where lower(email) = lower(trim(target_email)) and email_confirmed_at is not null;
  if target is null or target = auth.uid() then raise exception 'Choose another confirmed user account'; end if;
  if new_role = 'none' then delete from public.staff_roles where user_id = target;
  else
    insert into public.staff_roles(user_id, role) values (target, new_role)
    on conflict (user_id) do update set role = excluded.role, granted_at = now();
  end if;
  insert into public.admin_logs(admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'set_staff_role', 'user', target::text, jsonb_build_object('role', new_role));
end; $$;

-- New and edited listings wait for approval; owners cannot approve themselves.
create or replace function public.guard_listing_review()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare keys text[] := array['name','title','company_name','description','images','video_url','company_logo','price'];
  k text; changed boolean := false;
begin
  if public.has_permission('approvals') then return new; end if;
  if tg_op = 'INSERT' then
    new.review_status := 'pending'; new.rejection_reason := null;
    return new;
  end if;
  new.review_status := old.review_status; new.rejection_reason := old.rejection_reason;
  foreach k in array keys loop
    if (to_jsonb(new) -> k) is distinct from (to_jsonb(old) -> k) then changed := true; end if;
  end loop;
  if changed then new.review_status := 'pending'; new.rejection_reason := null; end if;
  return new;
end; $$;

-- Blocks orders, bookings and applications for unapproved listings.
create or replace function public.require_approved_listing()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare item uuid := (to_jsonb(new) ->> tg_argv[1])::uuid; ok boolean;
begin
  if item is null then return new; end if;
  execute format('select review_status = ''approved'' from public.%I where id = $1', tg_argv[0]) into ok using item;
  if ok is false then raise exception 'This listing is not approved yet'; end if;
  return new;
end; $$;

do $$
declare t text;
begin
  foreach t in array array['products', 'services_catalog', 'jobs'] loop
    -- existing rows stay published; only new ones start as pending
    execute format('alter table public.%I add column if not exists review_status text not null default ''approved'' check (review_status in (''pending'',''approved'',''rejected'')), add column if not exists rejection_reason text', t);
    execute format('alter table public.%I alter column review_status set default ''pending''', t);
    execute format('drop trigger if exists listing_review_guard on public.%I', t);
    execute format('create trigger listing_review_guard before insert or update on public.%I for each row execute function public.guard_listing_review()', t);
    execute format('drop policy if exists approved_only on public.%I', t);
    execute format('create policy approved_only on public.%I as restrictive for select to anon, authenticated using (review_status = ''approved'' or owner = auth.uid() or public.has_permission(''approvals''))', t);
    execute format('drop policy if exists staff_review_read on public.%I', t);
    execute format('create policy staff_review_read on public.%I for select to authenticated using (public.has_permission(''approvals''))', t);
  end loop;
end $$;

drop trigger if exists approved_only_order on public.order_items;
create trigger approved_only_order before insert on public.order_items for each row execute function public.require_approved_listing('products', 'product_id');
drop trigger if exists approved_only_booking on public.service_bookings;
create trigger approved_only_booking before insert on public.service_bookings for each row execute function public.require_approved_listing('services_catalog', 'service_id');
drop trigger if exists approved_only_application on public.job_applications;
create trigger approved_only_application before insert on public.job_applications for each row execute function public.require_approved_listing('jobs', 'job_id');

create or replace function public.review_listing(kind text, item uuid, decision text, reason text default '')
returns void language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare owner_id uuid;
begin
  if not public.has_permission('approvals') then raise exception 'Permission denied' using errcode = '42501'; end if;
  if kind not in ('products', 'services_catalog', 'jobs') or decision not in ('approved', 'rejected') then raise exception 'Invalid request'; end if;
  if decision = 'rejected' and btrim(coalesce(reason, '')) = '' then raise exception 'A rejection reason is required'; end if;
  execute format('update public.%I set review_status = $1, rejection_reason = $2 where id = $3 returning owner', kind)
    into owner_id using decision, case when decision = 'rejected' then left(btrim(reason), 500) end, item;
  if owner_id is null then raise exception 'Listing not found'; end if;
  insert into public.notifications(user_id, actor_id, kind, title, body, target_type, target_id)
  values (owner_id, auth.uid(), 'system', 'Listing ' || decision,
    left('Your listing was ' || decision || '. ' || coalesce(reason, ''), 500), 'listing', item::text);
  insert into public.admin_logs(admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'listing_' || decision, kind, item::text, jsonb_build_object('reason', left(coalesce(reason, ''), 300)));
end; $$;

drop policy if exists staff_reports_read on public.reports;
create policy staff_reports_read on public.reports for select to authenticated using (public.has_permission('reports'));
drop policy if exists staff_reports_update on public.reports;
create policy staff_reports_update on public.reports for update to authenticated using (public.has_permission('reports')) with check (public.has_permission('reports'));
drop policy if exists staff_tickets_read on public.support_tickets;
create policy staff_tickets_read on public.support_tickets for select to authenticated using (public.has_permission('support'));
drop policy if exists staff_tickets_update on public.support_tickets;
create policy staff_tickets_update on public.support_tickets for update to authenticated using (public.has_permission('support')) with check (public.has_permission('support'));
drop policy if exists staff_logs_read on public.admin_logs;
create policy staff_logs_read on public.admin_logs for select to authenticated using (public.has_permission('logs'));
grant select on public.admin_logs to authenticated;

create or replace function public.audit_staff_status()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  if new.status is distinct from old.status and (public.has_permission('reports') or public.has_permission('support')) then
    insert into public.admin_logs(admin_id, action, target_type, target_id, details)
    values (auth.uid(), 'status_change', tg_table_name, new.id::text, jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  return new;
end; $$;
drop trigger if exists audit_report_status on public.reports;
create trigger audit_report_status after update on public.reports for each row execute function public.audit_staff_status();
drop trigger if exists audit_ticket_status on public.support_tickets;
create trigger audit_ticket_status after update on public.support_tickets for each row execute function public.audit_staff_status();

revoke all on function public.set_staff_role(text, text), public.review_listing(text, uuid, text, text), public.my_permissions() from public, anon;
grant execute on function public.set_staff_role(text, text), public.review_listing(text, uuid, text, text), public.my_permissions() to authenticated;
grant execute on function public.has_permission(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
