begin;

-- Like totals are derived from the existing post_likes relation. posts has no
-- like_count column, and returning one aggregate row per visible post avoids
-- downloading every individual like to the browser.
create or replace function public.get_post_like_counts(p_post_ids uuid[])
returns table (post_id uuid, like_count bigint)
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select p.id, count(l.user_id)::bigint
  from public.posts p
  left join public.post_likes l on l.post_id = p.id
  where p.id = any(coalesce(p_post_ids, '{}'::uuid[]))
    and public.can_view_post(p.id)
  group by p.id;
$$;

revoke all on function public.get_post_like_counts(uuid[]) from public, anon;
grant execute on function public.get_post_like_counts(uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;
