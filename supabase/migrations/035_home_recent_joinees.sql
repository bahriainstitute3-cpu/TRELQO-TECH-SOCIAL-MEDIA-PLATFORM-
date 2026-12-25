create index if not exists profiles_recent_joinees_idx
  on public.profiles(created_at desc, id desc)
  where account_status = 'active';

create or replace function public.get_recent_joinees_page(
  before_created_at timestamptz default null,
  before_user_id uuid default null,
  page_limit integer default 12
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  v_limit integer := greatest(1, least(coalesce(page_limit, 12), 30));
  v_items jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_created_at timestamptz := null;
  v_next_user_id uuid := null;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  with candidates as (
    select p.id, p.username, p.name, p.avatar_url, p.is_private, p.created_at,
      (select count(*) from public.follows f where f.followed = p.id) as follower_count
    from public.profiles p
    where p.account_status = 'active'
      and p.id <> auth.uid()
      and (before_created_at is null or p.created_at < before_created_at
        or (p.created_at = before_created_at and p.id < before_user_id))
      and not exists (
        select 1 from public.follows f where f.follower = auth.uid() and f.followed = p.id
      )
      and not exists (
        select 1 from public.follow_requests r
        where r.requester = auth.uid() and r.target = p.id and r.status = 'pending'
      )
      and not exists (
        select 1 from public.blocked_users b
        where (b.user_id = auth.uid() and b.blocked_user_id = p.id)
          or (b.user_id = p.id and b.blocked_user_id = auth.uid())
      )
    order by p.created_at desc, p.id desc
    limit v_limit + 1
  ), page as (
    select * from candidates order by created_at desc, id desc limit v_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', page.id,
           'username', page.username,
           'name', page.name,
           'avatar_url', page.avatar_url,
           'is_private', page.is_private,
           'created_at', page.created_at,
           'follower_count', page.follower_count
         ) order by page.created_at desc, page.id desc), '[]'::jsonb),
         (select count(*) > v_limit from candidates)
  into v_items, v_has_more
  from page;

  if v_has_more then
    select (item->>'created_at')::timestamptz, (item->>'id')::uuid
      into v_next_created_at, v_next_user_id
      from jsonb_array_elements(v_items) item
      order by (item->>'created_at')::timestamptz asc, (item->>'id')::uuid asc
      limit 1;
  end if;

  return jsonb_build_object(
    'items', v_items,
    'hasMore', v_has_more,
    'nextCursor', case when v_has_more then jsonb_build_object('created_at', v_next_created_at, 'id', v_next_user_id) else null end
  );
end;
$$;

revoke all on function public.get_recent_joinees_page(timestamptz, uuid, integer) from public, anon;
grant execute on function public.get_recent_joinees_page(timestamptz, uuid, integer) to authenticated;
