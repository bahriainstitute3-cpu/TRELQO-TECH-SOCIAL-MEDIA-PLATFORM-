begin;

create or replace function public.admin_search_users(
  search_text text default '',
  status_filter text default 'all',
  verified_filter text default 'all',
  privacy_filter text default 'all',
  minimum_followers integer default null,
  maximum_followers integer default null,
  sort_key text default 'recent',
  descending boolean default true,
  page_limit integer default 50,
  page_offset integer default 0
)
returns table(
  id uuid, username text, name text, email text, role text, account_status text,
  is_private boolean, verification_badge text, created_at timestamptz,
  follower_count bigint, following_count bigint, post_count bigint,
  content_views bigint, like_count bigint, last_active_at timestamptz
)
language plpgsql stable security definer
set search_path = public, auth, pg_temp
set row_security = off
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return query
  with candidates as (
    select p.id, p.username::text as username, p.name::text as name, u.email::text as email,
      p.role::text as role, p.account_status::text as account_status, p.is_private,
      p.verification_badge::text as verification_badge, p.created_at,
      (select count(*) from public.follows f where f.followed = p.id) as followers,
      (select count(*) from public.follows f where f.follower = p.id) as following,
      (select count(*) from public.posts po where po.owner = p.id) as posts,
      (select coalesce(sum(po.view_count), 0)::bigint from public.posts po where po.owner = p.id) as views,
      (select count(*) from public.post_likes pl join public.posts po on po.id = pl.post_id where po.owner = p.id) as likes,
      u.last_sign_in_at,
      lower(coalesce(p.username, '') || ' ' || coalesce(p.name, '') || ' ' || coalesce(u.email, '') || ' ' || p.id::text) as search_blob
    from public.profiles p join auth.users u on u.id = p.id
  )
  select c.id, c.username, c.name, c.email, c.role, c.account_status, c.is_private,
    c.verification_badge, c.created_at, c.followers, c.following, c.posts, c.views, c.likes, c.last_sign_in_at
  from candidates c
  where (coalesce(trim(search_text), '') = '' or c.search_blob like '%' || lower(trim(search_text)) || '%')
    and (status_filter = 'all' or c.account_status = status_filter)
    and (verified_filter = 'all' or (verified_filter = 'verified' and c.verification_badge is not null) or (verified_filter = 'unverified' and c.verification_badge is null))
    and (privacy_filter = 'all' or (privacy_filter = 'private' and c.is_private) or (privacy_filter = 'public' and not c.is_private))
    and (minimum_followers is null or c.followers >= minimum_followers)
    and (maximum_followers is null or c.followers <= maximum_followers)
  order by
    case when sort_key = 'followers' and descending then c.followers end desc nulls last,
    case when sort_key = 'followers' and not descending then c.followers end asc nulls last,
    case when sort_key = 'following' and descending then c.following end desc nulls last,
    case when sort_key = 'following' and not descending then c.following end asc nulls last,
    case when sort_key = 'posts' and descending then c.posts end desc nulls last,
    case when sort_key = 'posts' and not descending then c.posts end asc nulls last,
    case when sort_key = 'views' and descending then c.views end desc nulls last,
    case when sort_key = 'views' and not descending then c.views end asc nulls last,
    case when sort_key = 'likes' and descending then c.likes end desc nulls last,
    case when sort_key = 'likes' and not descending then c.likes end asc nulls last,
    case when sort_key = 'active' and descending then c.last_sign_in_at end desc nulls last,
    case when sort_key = 'active' and not descending then c.last_sign_in_at end asc nulls last,
    case when sort_key = 'oldest' then c.created_at end asc nulls last,
    case when sort_key = 'recent' and descending then c.created_at end desc nulls last,
    case when sort_key = 'recent' and not descending then c.created_at end asc nulls last,
    c.id
  limit greatest(1, least(coalesce(page_limit, 50), 100))
  offset greatest(coalesce(page_offset, 0), 0);
end;
$$;

revoke all on function public.admin_search_users(text,text,text,text,integer,integer,text,boolean,integer,integer) from public, anon;
grant execute on function public.admin_search_users(text,text,text,text,integer,integer,text,boolean,integer,integer) to authenticated;
create index if not exists profiles_admin_created_idx on public.profiles(created_at desc, id);
notify pgrst, 'reload schema';
commit;
