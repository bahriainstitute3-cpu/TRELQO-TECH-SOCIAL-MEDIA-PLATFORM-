begin;

create index if not exists posts_home_feed_cursor_idx
  on public.posts (created_at desc, id desc);

-- Centralize post visibility for the home feed, Reels, comments and private
-- media. Public posts from public accounts are discoverable by every active
-- signed-in member. Private accounts require an approved follow; only-me
-- posts remain owner-only. Blocks and inactive owners always deny access.
create or replace function public.can_view_post(target_post uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select auth.uid() is not null
    and public.is_active_user()
    and exists (
      select 1
      from public.posts p
      join public.profiles owner_profile on owner_profile.id = p.owner
      where p.id = target_post
        and owner_profile.account_status = 'active'
        and not exists (
          select 1 from public.blocked_users b
          where (b.user_id = auth.uid() and b.blocked_user_id = p.owner)
             or (b.user_id = p.owner and b.blocked_user_id = auth.uid())
        )
        and (
          p.owner = auth.uid()
          or (
            p.visibility <> 'only_me'
            and (
              (p.visibility = 'public' and not owner_profile.is_private)
              or exists (
                select 1 from public.follows f
                where f.follower = auth.uid() and f.followed = p.owner
              )
            )
          )
        )
    );
$$;
revoke all on function public.can_view_post(uuid) from public;
grant execute on function public.can_view_post(uuid) to anon, authenticated;

drop policy if exists "Visible posts are readable" on public.posts;
create policy "Visible posts are readable" on public.posts
  for select to authenticated using (public.can_view_post(id));

create or replace function public.get_home_feed_page(
  p_before_created_at timestamptz default null,
  p_before_post_id uuid default null,
  p_page_limit integer default 20
)
returns setof public.posts
language plpgsql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_page_limit, 20), 40));
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'An active TRELQO account is required' using errcode = '42501';
  end if;

  return query
    select p.*
    from public.posts p
    where public.can_view_post(p.id)
      and (
        p_before_created_at is null
        or p.created_at < p_before_created_at
        or (p_before_post_id is not null and p.created_at = p_before_created_at and p.id < p_before_post_id)
      )
    order by p.created_at desc, p.id desc
    limit v_limit;
end;
$$;
revoke all on function public.get_home_feed_page(timestamptz, uuid, integer) from public, anon;
grant execute on function public.get_home_feed_page(timestamptz, uuid, integer) to authenticated;

-- Enable the existing authenticated/RLS-filtered Realtime subscription for
-- posts, if this Supabase project has the standard realtime publication.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'posts'
     ) then
    alter publication supabase_realtime add table public.posts;
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
