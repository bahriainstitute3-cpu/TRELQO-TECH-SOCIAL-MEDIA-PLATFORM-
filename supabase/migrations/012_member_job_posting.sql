begin;

drop policy if exists "Only admin creates jobs" on public.jobs;
drop policy if exists "Members create own open jobs" on public.jobs;
create policy "Members create own open jobs" on public.jobs
  for insert to authenticated
  with check (
    auth.uid() = owner
    and public.is_active_user()
    and (public.is_admin() or status = 'open')
  );

drop policy if exists "Only admin edits jobs" on public.jobs;
create policy "Admins edit jobs and owners edit their own" on public.jobs
  for update to authenticated
  using (public.is_admin() or (auth.uid() = owner and public.is_active_user()))
  with check (
    public.is_admin()
    or (auth.uid() = owner and public.is_active_user() and status in ('open', 'closed'))
  );

drop policy if exists "Only admin deletes jobs" on public.jobs;
create policy "Admins or owners delete jobs" on public.jobs
  for delete to authenticated
  using (public.is_admin() or (auth.uid() = owner and public.is_active_user()));

grant select, insert, update, delete on public.jobs to authenticated;

commit;
