begin;

drop function if exists public.get_profile_connections_page(uuid, text, text, uuid, integer);

create function public.get_profile_connections_page(
  target_user uuid,
  kind text,
  p_before_name text default null,
  p_before_id uuid default null,
  p_limit integer default 20,
  p_search text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
  v_items jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_name text := null;
  v_next_id uuid := null;
  v_search text := lower(trim(coalesce(p_search, '')));
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Authentication required'; end if;
  if kind not in ('followers', 'following') then raise exception 'Invalid connection type'; end if;
  if not exists (select 1 from public.profiles t where t.id = target_user and t.account_status = 'active') then
    raise exception 'Profile unavailable';
  end if;
  if exists (
    select 1 from public.blocked_users b
    where (b.user_id = auth.uid() and b.blocked_user_id = target_user)
       or (b.user_id = target_user and b.blocked_user_id = auth.uid())
  ) then raise exception 'Profile unavailable'; end if;
  if exists (select 1 from public.profiles t where t.id = target_user and t.is_private)
     and not public.is_admin()
     and not exists (select 1 from public.follows f where f.follower = auth.uid() and f.followed = target_user)
  then
    raise exception 'Follow this private account to view connections';
  end if;

  with candidates as (
    select p.id, p.username, p.name, p.avatar_url
    from public.profiles p
    join public.follows f on
      (kind = 'followers' and f.followed = target_user and f.follower = p.id)
      or (kind = 'following' and f.follower = target_user and f.followed = p.id)
    where p.id <> target_user
      and p.account_status = 'active'
      and (v_search = '' or lower(p.name) like '%' || v_search || '%' or lower(p.username) like '%' || v_search || '%')
      and (p_before_name is null or p.name > p_before_name or (p.name = p_before_name and p.id > p_before_id))
      and not exists (
        select 1 from public.blocked_users b
        where (b.user_id = auth.uid() and b.blocked_user_id = p.id)
           or (b.user_id = p.id and b.blocked_user_id = auth.uid())
      )
    order by p.name, p.id
    limit v_limit + 1
  ), page as (
    select * from candidates order by name, id limit v_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', page.id, 'username', page.username, 'name', page.name, 'avatar_url', page.avatar_url) order by page.name, page.id), '[]'::jsonb),
         (select count(*) > v_limit from candidates)
  into v_items, v_has_more
  from page;

  if v_has_more then
    select (item->>'name'), (item->>'id')::uuid
      into v_next_name, v_next_id
      from jsonb_array_elements(v_items) item
      order by (item->>'name') desc, (item->>'id')::uuid desc
      limit 1;
  end if;
  return jsonb_build_object(
    'items', v_items,
    'nextCursor', case when v_has_more then jsonb_build_object('name', v_next_name, 'id', v_next_id) else null end,
    'hasMore', v_has_more
  );
end;
$$;

revoke all on function public.get_profile_connections_page(uuid, text, text, uuid, integer, text) from public;
grant execute on function public.get_profile_connections_page(uuid, text, text, uuid, integer, text) to authenticated;

commit;
