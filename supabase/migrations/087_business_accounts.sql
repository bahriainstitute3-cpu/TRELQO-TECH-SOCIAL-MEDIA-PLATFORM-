begin;
create table if not exists public.business_accounts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft','pending','under_review','info_requested','approved','rejected','suspended')),
  activities text[] not null default '{}' check (activities <@ array['seller','provider','employer']),
  data jsonb not null default '{}' check (pg_column_size(data) < 20000),
  note text not null default '',
  submitted_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.business_accounts enable row level security;
revoke all on public.business_accounts from anon, authenticated;
grant select on public.business_accounts to authenticated; -- all writes go through the functions
drop policy if exists business_read on public.business_accounts;
create policy business_read on public.business_accounts for select to authenticated
  using (user_id = auth.uid() or public.has_permission('approvals'));

create or replace function public.save_business_application(p_data jsonb, p_activities text[], p_submit boolean)
returns void language plpgsql security definer set search_path = public, auth, pg_temp set row_security = off as $$
declare cur text; k text;
begin
  if not public.is_active_user() then raise exception 'Sign in with an active account'; end if;
  select status into cur from business_accounts where user_id = auth.uid() for update;
  if cur is not null and cur not in ('draft','rejected','info_requested') then raise exception 'Application can no longer be edited'; end if;
  if p_submit then
    if not exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null) then raise exception 'Verify your email first'; end if;
    if coalesce(cardinality(p_activities),0) = 0 then raise exception 'Choose at least one activity'; end if;
    foreach k in array array['full_name','business_name','phone','category','description','country','city'] loop
      if coalesce(trim(p_data->>k),'') = '' then raise exception 'Missing field: %', k; end if;
    end loop;
  end if;
  insert into business_accounts(user_id,status,activities,data,submitted_at)
  values (auth.uid(), case when p_submit then 'pending' else 'draft' end, p_activities, p_data, case when p_submit then now() end)
  on conflict (user_id) do update set status=excluded.status, activities=excluded.activities, data=excluded.data,
    submitted_at=excluded.submitted_at, updated_at=now();
  if p_submit then
    insert into notifications(user_id,kind,title,body,target_type,target_id)
    select user_id,'system','New business application',left(p_data->>'business_name',200),'business_application',auth.uid()::text from staff_roles;
  end if;
end $$;

create or replace function public.review_business(p_user uuid, p_status text, p_note text default '')
returns void language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare cur text;
begin
  if not public.has_permission('approvals') then raise exception 'Not allowed' using errcode='42501'; end if;
  if p_user = auth.uid() then raise exception 'You cannot review your own application'; end if;
  select status into cur from business_accounts where user_id = p_user for update;
  if not coalesce(
     (p_status in ('under_review','approved','rejected','info_requested') and cur in ('pending','under_review'))
     or (p_status='suspended' and cur='approved') or (p_status='approved' and cur='suspended'), false)
    then raise exception 'Invalid change: % to %', cur, p_status; end if;
  if p_status in ('rejected','info_requested','suspended') and trim(coalesce(p_note,''))='' then raise exception 'A reason is required'; end if;
  update business_accounts set status=p_status, note=coalesce(p_note,''), updated_at=now() where user_id=p_user;
  insert into notifications(user_id,actor_id,kind,title,body,target_type,target_id)
  values (p_user,auth.uid(),'system','Business account: '||replace(p_status,'_',' '),left(coalesce(p_note,''),500),'business_application',p_user::text);
  insert into admin_logs(admin_id,action,target_type,target_id,details)
  values (auth.uid(),'business_'||p_status,'business_account',p_user::text,jsonb_build_object('from',cur,'note',p_note));
end $$;

create or replace function public.business_suspended(u uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp set row_security = off as
$$ select exists(select 1 from business_accounts where user_id=u and status='suspended') $$;

do $$ declare t text; begin
  foreach t in array array['products','services_catalog','jobs'] loop
    execute format('drop policy if exists hide_suspended on public.%I', t);
    execute format('create policy hide_suspended on public.%I as restrictive for select to anon, authenticated using (not public.business_suspended(owner) or owner=auth.uid() or public.has_permission(''approvals''))', t);
    execute format('drop policy if exists block_suspended on public.%I', t);
    execute format('create policy block_suspended on public.%I as restrictive for insert to authenticated with check (not public.business_suspended(auth.uid()))', t);
  end loop;
end $$;

-- Employers see applicants for their own jobs only, without admin notes.
create or replace function public.my_job_applicants()
returns table(id uuid, job_title text, full_name text, email text, phone text, status text, created_at timestamptz)
language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select a.id, j.title, a.full_name, a.email, a.phone, a.status, a.created_at
  from job_applications a join jobs j on j.id=a.job_id
  where j.owner=auth.uid() and public.is_active_user() and not public.business_suspended(auth.uid())
    and exists(select 1 from business_accounts b where b.user_id=auth.uid() and b.status='approved')
  order by a.created_at desc limit 200
$$;

revoke all on function public.save_business_application(jsonb,text[],boolean), public.review_business(uuid,text,text), public.my_job_applicants() from public, anon;
grant execute on function public.save_business_application(jsonb,text[],boolean), public.review_business(uuid,text,text), public.my_job_applicants() to authenticated;
revoke insert, update, delete on public.admin_logs from anon, authenticated;
notify pgrst, 'reload schema';
commit;
