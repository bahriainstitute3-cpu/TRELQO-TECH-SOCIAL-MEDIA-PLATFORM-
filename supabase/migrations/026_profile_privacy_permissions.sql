begin;

-- The existing owner-only RLS policy is the row security boundary. PostgreSQL
-- still requires a table/column UPDATE grant before it evaluates that policy.
alter table public.profiles
  add column if not exists is_private boolean not null default false;
alter table public.profiles enable row level security;
drop policy if exists "edit own profile" on public.profiles;
create policy "edit own profile" on public.profiles
  for update to authenticated
  using (auth.uid() = id and public.is_active_user())
  with check (auth.uid() = id and public.is_active_user());

grant usage on schema public to authenticated;
revoke update on table public.profiles from public, anon, authenticated;
grant update (
  username,
  name,
  headline,
  bio,
  skills,
  location,
  city,
  avatar_url,
  cover_url,
  website,
  instagram_url,
  linkedin_url,
  youtube_url,
  links,
  message_privacy,
  is_private,
  app_language,
  reduced_motion,
  font_scale,
  updated_at
) on table public.profiles to authenticated;
grant select (id, is_private) on table public.profiles to authenticated;

-- A private profile's avatar and cover are protected media too. Public profile
-- images remain readable; private images require ownership or an approved follow.
create or replace function public.can_access_media(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select
    exists (
      select 1
      from public.profiles p
      where (
          right(coalesce(p.avatar_url, ''), length(object_name) + 1) = '/' || object_name
          or right(coalesce(p.cover_url, ''), length(object_name) + 1) = '/' || object_name
        )
        and p.account_status = 'active'
        and (
          not p.is_private
          or p.id = auth.uid()
          or exists (
            select 1 from public.follows f
            where f.follower = auth.uid() and f.followed = p.id
          )
        )
    )
    or exists (
      select 1
      from public.posts p
      where (
          right(coalesce(p.media_url, ''), length(object_name) + 1) = '/' || object_name
          or exists (
            select 1 from unnest(coalesce(p.media_urls, '{}'::text[])) as media_url(url)
            where right(media_url.url, length(object_name) + 1) = '/' || object_name
          )
          or right(coalesce(p.thumbnail_url, ''), length(object_name) + 1) = '/' || object_name
        )
        and public.can_view_post(p.id)
    )
    or exists (
      select 1
      from public.stories s
      where (
          right(coalesce(s.media_url, ''), length(object_name) + 1) = '/' || object_name
          or right(coalesce(s.audio_url, ''), length(object_name) + 1) = '/' || object_name
        )
        and public.can_view_story(s.id)
    );
$$;

revoke all on function public.can_access_media(text) from public;
grant execute on function public.can_access_media(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
