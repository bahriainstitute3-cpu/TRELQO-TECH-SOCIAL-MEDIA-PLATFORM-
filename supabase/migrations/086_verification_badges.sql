begin;

create table if not exists public.verification_history (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
  badge text, action text not null, actor_id uuid references public.profiles(id), reason text not null default '',
  created_at timestamptz not null default now()
);
alter table public.verification_history enable row level security;
alter table public.profiles add column if not exists verification_badge text, add column if not exists verification_awarded_at timestamptz;
alter table public.verification_applications add column if not exists reviewed_by uuid references public.profiles(id),
  add column if not exists reviewed_at timestamptz, add column if not exists admin_note text;

create or replace function public.admin_review_verification_application(
  target_application uuid,
  decision text,
  decision_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  application_row public.verification_applications%rowtype;
  next_status text;
  clean_note text := left(btrim(coalesce(decision_note, '')), 2000);
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if decision not in ('approve', 'reject') then
    raise exception 'Decision must be approve or reject';
  end if;
  if decision = 'reject' and clean_note = '' then
    raise exception 'Add a reason before rejecting an application';
  end if;

  select * into application_row
  from public.verification_applications
  where id = target_application
  for update;
  if not found or application_row.status <> 'pending' then
    raise exception 'This application is no longer pending';
  end if;

  next_status := case when decision = 'approve' then 'approved' else 'rejected' end;
  update public.verification_applications
  set status = next_status,
      admin_note = nullif(clean_note, ''),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = target_application;

  if decision = 'approve' then
    update public.profiles
    set verification_badge = case when verification_badge is null then 'blue' else verification_badge end,
        verification_awarded_at = coalesce(verification_awarded_at, now())
    where id = application_row.user_id;
  end if;

  insert into public.verification_history(user_id, badge, action, actor_id, reason)
  values (application_row.user_id,
          case when decision = 'approve' then 'blue' else null end,
          next_status, auth.uid(), coalesce(nullif(clean_note, ''), 'Verification application reviewed'));

  insert into public.notifications(user_id, actor_id, kind, title, body, target_type, target_id)
  values (application_row.user_id, auth.uid(), 'system',
          case when decision = 'approve' then 'Verification approved' else 'Verification application update' end,
          left(case when decision = 'approve'
            then 'Your verification application was approved.'
            else 'Your verification application was declined. ' || clean_note end, 500),
          'verification', target_application::text);
end;
$$;

revoke all on function public.admin_review_verification_application(uuid, text, text) from public, anon;
grant execute on function public.admin_review_verification_application(uuid, text, text) to authenticated;

create or replace function public.admin_set_badge(target_user uuid, color text)
returns void language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare chosen text := nullif(color, '');
begin
  if not public.is_admin() then raise exception 'Admin access required' using errcode = '42501'; end if;
  if chosen is not null and chosen not in ('golden','blue','black','silver','white') then raise exception 'Invalid badge colour'; end if;
  update public.profiles set verification_badge = chosen, verification_awarded_at = case when chosen is null then null else now() end where id = target_user;
  if not found then raise exception 'User not found'; end if;
  insert into public.verification_history(user_id, badge, action, actor_id, reason)
  values (target_user, chosen, case when chosen is null then 'removed' else 'awarded' end, auth.uid(), 'Set by admin');
  insert into public.notifications(user_id, actor_id, kind, title, body, target_type, target_id)
  values (target_user, auth.uid(), 'system', case when chosen is null then 'Verification badge removed' else 'You are now verified' end,
    case when chosen is null then 'An admin removed your badge.' else 'An admin gave you a ' || chosen || ' badge.' end, 'profile', target_user::text);
  insert into public.admin_logs(admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'set_badge', 'user', target_user::text, jsonb_build_object('color', chosen));
end; $$;
revoke all on function public.admin_set_badge(uuid, text) from public, anon;
grant execute on function public.admin_set_badge(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
