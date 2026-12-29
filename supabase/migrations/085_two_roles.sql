begin;

-- Only two levels: Super Admin (everything) and Admin (daily moderation).
delete from public.staff_roles where role <> 'admin';
alter table public.staff_roles drop constraint if exists staff_roles_role_check;
alter table public.staff_roles add constraint staff_roles_role_check check (role = 'admin');

create or replace function public.has_permission(perm text)
returns boolean language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select public.is_admin() or (public.is_active_user()
    and perm in ('approvals', 'reports', 'support', 'content', 'analytics')
    and exists (select 1 from public.staff_roles s where s.user_id = auth.uid() and s.role = 'admin'));
$$;

notify pgrst, 'reload schema';
commit;
