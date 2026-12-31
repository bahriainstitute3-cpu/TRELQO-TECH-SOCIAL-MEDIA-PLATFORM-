-- Recent Joinees: tick (verified) wale accounts sab se pehle, phir naye members.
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
  v_cursor_verified integer := 0;
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if before_user_id is not null then
    select (p.verification_badge is not null)::integer into v_cursor_verified
    from public.profiles p where p.id = before_user_id;
    v_cursor_verified := coalesce(v_cursor_verified, 0);
  end if;

  with candidates as (
    select p.id, p.username, p.name, p.avatar_url, p.is_private, p.created_at, p.verification_badge,
      (p.verification_badge is not null)::integer as verified
    from public.profiles p
    where p.account_status = 'active'
      and p.id <> auth.uid()
      and (before_created_at is null
        or ((p.verification_badge is not null)::integer, p.created_at, p.id)
           < (v_cursor_verified, before_created_at, before_user_id))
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
    order by verified desc, p.created_at desc, p.id desc
    limit v_limit + 1
  ), numbered as (
    select c.*, row_number() over (order by c.verified desc, c.created_at desc, c.id desc) as position
    from candidates c
  )
  select jsonb_build_object(
    'items', coalesce(jsonb_agg(jsonb_build_object(
        'id', n.id,
        'username', n.username,
        'name', n.name,
        'avatar_url', n.avatar_url,
        'is_private', n.is_private,
        'created_at', n.created_at,
        'verification_badge', n.verification_badge,
        'follower_count', (select count(*) from public.follows f where f.followed = n.id)
      ) order by n.position) filter (where n.position <= v_limit), '[]'::jsonb),
    'hasMore', count(*) > v_limit,
    'nextCursor', case when count(*) > v_limit then
      (jsonb_agg(jsonb_build_object('created_at', n.created_at, 'id', n.id)) filter (where n.position = v_limit)) -> 0
    end
  )
  into v_result
  from numbered n;

  return v_result;
end;
$$;

revoke all on function public.get_recent_joinees_page(timestamptz, uuid, integer) from public, anon;
grant execute on function public.get_recent_joinees_page(timestamptz, uuid, integer) to authenticated;
