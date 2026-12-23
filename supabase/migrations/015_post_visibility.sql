begin;

alter table public.posts
  add column if not exists visibility text not null default 'public';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.posts'::regclass
      and conname = 'posts_visibility_check'
  ) then
    alter table public.posts
      add constraint posts_visibility_check
      check (visibility in ('public', 'private'));
  end if;
end;
$$;

create or replace function public.can_view_post(target_post uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1
    from public.posts p
    join public.profiles op on op.id = p.owner
    where p.id = target_post
      and op.account_status = 'active'
      and public.is_active_user()
      and not exists (
        select 1 from public.blocked_users b
        where (b.user_id = auth.uid() and b.blocked_user_id = p.owner)
           or (b.user_id = p.owner and b.blocked_user_id = auth.uid())
      )
      and (
        p.owner = auth.uid()
        or (
          p.visibility = 'public'
          and not exists (select 1 from public.profiles tp where tp.id = p.owner and tp.is_private)
        )
        or exists (select 1 from public.follows f where f.follower = auth.uid() and f.followed = p.owner)
      )
  );
$$;

revoke all on function public.can_view_post(uuid) from public;
grant execute on function public.can_view_post(uuid) to anon, authenticated;

create or replace function public.get_profile_counts(target_user uuid)
returns table (followers bigint, following bigint, posts bigint, reels bigint)
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select
    (select count(*) from public.follows f where f.followed = target_user),
    (select count(*) from public.follows f where f.follower = target_user),
    (select count(*) from public.posts p where p.owner = target_user and p.media_type <> 'video' and public.can_view_post(p.id)),
    (select count(*) from public.posts p where p.owner = target_user and p.media_type = 'video' and p.media_url is not null and public.can_view_post(p.id));
$$;

notify pgrst, 'reload schema';
commit;
