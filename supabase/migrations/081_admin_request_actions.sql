begin;

grant select, delete on public.verification_applications to authenticated;
grant select, insert, update, delete on public.support_tickets to authenticated;
grant select, insert on public.support_messages to authenticated;
grant select, insert, update, delete on public.reports to authenticated;
grant select, insert, delete on public.message_reports to authenticated;

drop policy if exists verification_applications_admin_delete on public.verification_applications;
create policy verification_applications_admin_delete on public.verification_applications
  for delete to authenticated using (public.is_admin());

drop policy if exists support_ticket_admin_delete on public.support_tickets;
create policy support_ticket_admin_delete on public.support_tickets
  for delete to authenticated using (public.is_admin());

drop policy if exists reports_admin_delete on public.reports;
create policy reports_admin_delete on public.reports
  for delete to authenticated using (public.is_admin());

-- A delete needs to read the row, so the admin also gets a select policy.
drop policy if exists reports_admin_select on public.reports;
create policy reports_admin_select on public.reports
  for select to authenticated using (public.is_admin());

drop policy if exists message_reports_admin_select on public.message_reports;
create policy message_reports_admin_select on public.message_reports
  for select to authenticated using (public.is_admin());

drop policy if exists message_reports_admin_delete on public.message_reports;
create policy message_reports_admin_delete on public.message_reports
  for delete to authenticated using (public.is_admin());

create or replace function public.admin_review_report(target_report uuid, new_status text, note text default '')
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if new_status not in ('open', 'reviewed', 'resolved', 'dismissed') then
    raise exception 'Invalid report status';
  end if;
  update public.reports
  set status = new_status,
      resolution_note = left(coalesce(note, ''), 500),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = target_report;
  if not found then raise exception 'Report not found'; end if;
  insert into public.admin_logs (admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'review_report', 'report', target_report::text,
    jsonb_build_object('status', new_status, 'note', left(coalesce(note, ''), 300)));
end;
$$;
revoke all on function public.admin_review_report(uuid, text, text) from public, anon;
grant execute on function public.admin_review_report(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
