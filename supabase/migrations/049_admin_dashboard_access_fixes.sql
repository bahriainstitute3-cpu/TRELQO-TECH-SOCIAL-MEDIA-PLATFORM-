begin;

-- Keep applicant self-access and grant read access only to the authenticated
-- backend-authorized administrator. The review RPC remains the only write path.
alter table public.verification_applications enable row level security;
drop policy if exists verification_applications_admin_select on public.verification_applications;
create policy verification_applications_admin_select on public.verification_applications
  for select to authenticated using (public.is_admin());

create index if not exists verification_applications_status_created_idx
  on public.verification_applications(status, created_at desc);

notify pgrst, 'reload schema';
commit;
