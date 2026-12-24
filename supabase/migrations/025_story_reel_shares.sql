begin;

alter table public.stories
  add column if not exists shared_post_id uuid references public.posts(id) on delete set null;

create index if not exists stories_shared_post_idx
  on public.stories (shared_post_id)
  where shared_post_id is not null;

create or replace function public.can_view_story(target_story uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1 from public.stories s
    join public.profiles p on p.id = s.owner
    where s.id = target_story
      and s.expires_at > now()
      and p.account_status = 'active'
      and public.is_active_user()
      and not exists (
        select 1 from public.blocked_users b
        where (b.user_id = auth.uid() and b.blocked_user_id = s.owner)
           or (b.user_id = s.owner and b.blocked_user_id = auth.uid())
      )
      and (
        s.owner = auth.uid()
        or not p.is_private
        or exists (select 1 from public.follows f where f.follower = auth.uid() and f.followed = s.owner)
      )
      and (s.shared_post_id is null or public.can_view_post(s.shared_post_id))
  );
$$;

revoke all on function public.can_view_story(uuid) from public;
grant execute on function public.can_view_story(uuid) to authenticated;

drop policy if exists "Members create own stories" on public.stories;
create policy "Members create own stories" on public.stories
  for insert to authenticated with check (
    owner = auth.uid()
    and public.is_active_user()
    and (
      shared_post_id is null
      or exists (
        select 1 from public.posts p
        where p.id = shared_post_id and p.media_type = 'video' and public.can_view_post(p.id)
      )
    )
  );

notify pgrst, 'reload schema';
commit;
