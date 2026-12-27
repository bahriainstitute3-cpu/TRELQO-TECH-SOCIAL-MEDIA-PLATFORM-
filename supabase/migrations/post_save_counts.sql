-- Returns only the number of saves per post, never who saved it.
create or replace function public.get_post_save_counts(target_posts uuid[])
returns table (post_id uuid, save_count bigint)
language sql stable security definer set search_path = ''
as $$
  select s.post_id, count(*)
  from public.saved_items s
  where s.post_id = any(target_posts[1:200])
  group by s.post_id;
$$;

revoke all on function public.get_post_save_counts(uuid[]) from public, anon;
grant execute on function public.get_post_save_counts(uuid[]) to authenticated;
