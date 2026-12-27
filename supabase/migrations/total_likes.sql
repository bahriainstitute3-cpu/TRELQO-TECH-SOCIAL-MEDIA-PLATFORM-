-- Total likes on one user's posts. Returns a number only.
create or replace function public.get_total_likes(target_user uuid)
returns bigint
language sql stable security definer set search_path = ''
as $$
  select count(*)
  from public.post_likes l
  join public.posts p on p.id = l.post_id
  where p.owner = target_user;
$$;

revoke all on function public.get_total_likes(uuid) from public, anon;
grant execute on function public.get_total_likes(uuid) to authenticated;
