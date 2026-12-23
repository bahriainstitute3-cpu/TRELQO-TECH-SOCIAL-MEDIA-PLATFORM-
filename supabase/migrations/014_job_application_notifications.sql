begin;

-- Notify the job owner only after a valid application has been inserted.
-- The notification contains no applicant contact details; those stay behind
-- the existing application access controls.
create or replace function public.notify_job_owner_of_application()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  recipient_id uuid;
  role_title text;
begin
  select j.owner, j.title
    into recipient_id, role_title
    from public.jobs j
   where j.id = new.job_id;

  if recipient_id is not null and recipient_id <> new.user_id then
    insert into public.notifications (user_id, actor_id, kind, title, body, target_type, target_id)
    values (
      recipient_id,
      new.user_id,
      'application_update',
      'New job application',
      left(new.full_name || ' applied for ' || coalesce(role_title, 'your job'), 500),
      'application',
      new.id::text
    );
  end if;

  return new;
end;
$$;

revoke all on function public.notify_job_owner_of_application() from public, anon, authenticated;

drop trigger if exists job_application_owner_notification on public.job_applications;
create trigger job_application_owner_notification
after insert on public.job_applications
for each row execute function public.notify_job_owner_of_application();

commit;
