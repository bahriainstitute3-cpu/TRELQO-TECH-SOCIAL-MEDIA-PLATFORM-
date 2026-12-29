begin;
alter table public.products add column if not exists pickup_available text not null default 'no';
alter table public.services_catalog add column if not exists experience text not null default '',
  add column if not exists skills text not null default '', add column if not exists portfolio_url text not null default '';
alter table public.jobs add column if not exists contact_email text not null default '';

create or replace function public.pending_listings()
returns table(kind text, id uuid, title text, owner_name text, details jsonb, created_at timestamptz)
language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select x.kind, x.id, x.title, b.data->>'business_name', x.details, x.created_at from (
    select 'products' kind, p.id, p.name title, p.owner, to_jsonb(p) details, p.created_at from products p where p.review_status='pending'
    union all select 'services_catalog', s.id, s.title, s.owner, to_jsonb(s), s.created_at from services_catalog s where s.review_status='pending'
    union all select 'jobs', j.id, j.title, j.owner, to_jsonb(j), j.created_at from jobs j where j.review_status='pending'
  ) x left join business_accounts b on b.user_id=x.owner
  where public.has_permission('approvals') order by x.created_at limit 200
$$;

create or replace function public.review_listing(kind text, target uuid, decision text, reason text default '')
returns void language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare who uuid;
begin
  if not public.has_permission('approvals') then raise exception 'Not allowed' using errcode='42501'; end if;
  if kind not in ('products','services_catalog','jobs') or decision not in ('approved','rejected') then raise exception 'Invalid request'; end if;
  if decision='rejected' and trim(coalesce(reason,''))='' then raise exception 'A reason is required'; end if;
  execute format('update public.%I set review_status=$1, rejection_reason=$2 where id=$3 and review_status=''pending'' returning owner', kind)
    into who using decision, nullif(reason,''), target;
  if who is null then raise exception 'This listing is no longer pending'; end if;
  insert into notifications(user_id,actor_id,kind,title,body,target_type,target_id)
  values(who,auth.uid(),'system','Your listing was '||decision,left(coalesce(reason,''),500),kind,target::text);
  insert into admin_logs(admin_id,action,target_type,target_id,details)
  values(auth.uid(),'listing_'||decision,kind,target::text,jsonb_build_object('reason',reason));
end $$;
revoke all on function public.pending_listings(), public.review_listing(text,uuid,text,text) from public, anon;
grant execute on function public.pending_listings(), public.review_listing(text,uuid,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
