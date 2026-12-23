-- Optional legacy recommendation schema (currently unused by the MVP frontend).
alter table services add column if not exists category text not null default 'Other';

create table if not exists views (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references profiles on delete cascade,
  service_id bigint not null references services on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists views_user_created_at_idx on views (user_id, created_at);
alter table views enable row level security;

drop policy if exists "add own view" on views;
create policy "add own view" on views for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "read own views" on views;
create policy "read own views" on views for select to authenticated using (auth.uid() = user_id);

-- Ranks services by categories the signed-in user viewed most in the last 30 days.
create or replace function for_you()
returns setof services
language sql
stable
set search_path = public, pg_temp
as $$
  select s.* from public.services s
  left join (
    select x.category, count(*) as n
    from public.views v
    join public.services x on x.id = v.service_id
    where v.user_id = auth.uid() and v.created_at > now() - interval '30 days'
    group by x.category
  ) c on c.category = s.category
  order by coalesce(c.n, 0) desc, s.created_at desc
  limit 50
$$;
