begin;
create or replace function public.admin_recipients() returns setof uuid
language sql stable security definer set search_path = public, auth, pg_temp set row_security = off as $$
  select user_id from public.staff_roles
  union select id from public.profiles where role = 'admin'
  union select id from auth.users where lower(email) = 'trelqotechcontact@gmail.com' and email_confirmed_at is not null
$$;
revoke all on function public.admin_recipients() from public, anon, authenticated;

-- Listing sent for review (new or edited) -> notify admins.
create or replace function public.notify_listing_pending()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  if new.review_status = 'pending' and (tg_op = 'INSERT' or old.review_status is distinct from 'pending') then
    insert into notifications(user_id, actor_id, kind, title, body, target_type, target_id)
    select p.id, new.owner, 'system', 'Listing waiting for review',
      left(coalesce(to_jsonb(new)->>'name', to_jsonb(new)->>'title', ''), 500), 'admin_review', new.id::text
    from profiles p where p.id in (select public.admin_recipients()) and p.id <> new.owner;
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['products','services_catalog','jobs'] loop
    execute format('drop trigger if exists listing_pending_notify on public.%I', t);
    execute format('create trigger listing_pending_notify after insert or update on public.%I for each row execute function public.notify_listing_pending()', t);
  end loop;
end $$;

-- New business application -> admins who are not already notified as staff.
create or replace function public.notify_business_pending()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  if new.status = 'pending' and (tg_op = 'INSERT' or old.status is distinct from 'pending') then
    insert into notifications(user_id, actor_id, kind, title, body, target_type, target_id)
    select p.id, new.user_id, 'system', 'New business application', left(coalesce(new.data->>'business_name',''), 500), 'admin_review', new.user_id::text
    from profiles p where p.id in (select public.admin_recipients()) and p.id <> new.user_id
      and p.id not in (select user_id from staff_roles);
  end if;
  return new;
end $$;
drop trigger if exists business_pending_notify on public.business_accounts;
create trigger business_pending_notify after insert or update on public.business_accounts
  for each row execute function public.notify_business_pending();

-- Job application -> notify the employer.
create or replace function public.notify_job_owner_of_application()
returns trigger language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  insert into notifications(user_id, actor_id, kind, title, body, target_type, target_id)
  select j.owner, new.user_id, 'application_update', 'New job application',
    left(new.full_name || ' applied for ' || j.title, 500), 'business_applicant', new.id::text
  from jobs j where j.id = new.job_id and j.owner <> new.user_id;
  return new;
end $$;
drop trigger if exists job_application_owner_notification on public.job_applications;
create trigger job_application_owner_notification after insert on public.job_applications
  for each row execute function public.notify_job_owner_of_application();

-- One-time: tell admins about listings that are already waiting.
insert into public.notifications(user_id, kind, title, body, target_type)
select p.id, 'system', 'Listings waiting for review', 'Open Admin, then Pending listings.', 'admin_review'
from public.profiles p where p.id in (select public.admin_recipients())
  and (exists(select 1 from public.products where review_status='pending')
    or exists(select 1 from public.services_catalog where review_status='pending')
    or exists(select 1 from public.jobs where review_status='pending'));
commit;
