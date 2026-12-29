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

revoke all on function public.pending_listings() from public, anon;
grant execute on function public.pending_listings() to authenticated;
notify pgrst, 'reload schema';
commit;
