begin;

-- Keep the current batched comment count API aligned with the frontend. Counts
-- are returned only for posts the authenticated viewer may see.
create or replace function public.get_post_comment_counts(target_posts uuid[])
returns table (post_id uuid, comment_count bigint)
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select p.id, count(c.id)::bigint
  from public.posts p
  left join public.post_comments c on c.post_id = p.id
  where p.id = any(coalesce(target_posts, '{}'::uuid[]))
    and public.can_view_post(p.id)
  group by p.id;
$$;
revoke all on function public.get_post_comment_counts(uuid[]) from public, anon;
grant execute on function public.get_post_comment_counts(uuid[]) to authenticated;

-- Compatibility for older clients that request one post at a time. This uses
-- the same visibility predicate and returns zero for missing or hidden posts.
create or replace function public.get_post_comment_count(target_post uuid)
returns bigint
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select count(c.id)::bigint
  from public.posts p
  left join public.post_comments c on c.post_id = p.id
  where p.id = target_post
    and public.can_view_post(p.id);
$$;
revoke all on function public.get_post_comment_count(uuid) from public, anon;
grant execute on function public.get_post_comment_count(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
