begin;

-- Dedicated private buckets for new media. Keep trelqo-media intact so old
-- profile, post, story, and message records continue to resolve.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', false, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('posts', 'posts', false, 41943040, array['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  ('videos', 'videos', false, 52428800, array['video/mp4', 'video/webm'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.posts
  add column if not exists media_urls text[] not null default '{}',
  add column if not exists thumbnail_url text;

update public.posts
set media_urls = array[media_url]
where media_url is not null and cardinality(media_urls) = 0;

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
      select 1 from public.profiles p
      where right(coalesce(p.avatar_url, ''), length(object_name) + 1) = '/' || object_name
         or right(coalesce(p.cover_url, ''), length(object_name) + 1) = '/' || object_name
    )
    or exists (
      select 1 from public.posts p
      where (
          right(coalesce(p.media_url, ''), length(object_name) + 1) = '/' || object_name
          or exists (select 1 from unnest(coalesce(p.media_urls, '{}'::text[])) as media_url(url) where right(media_url.url, length(object_name) + 1) = '/' || object_name)
          or right(coalesce(p.thumbnail_url, ''), length(object_name) + 1) = '/' || object_name
        ) and public.can_view_post(p.id)
    )
    or exists (
      select 1 from public.stories s
      where (right(coalesce(s.media_url, ''), length(object_name) + 1) = '/' || object_name
          or right(coalesce(s.audio_url, ''), length(object_name) + 1) = '/' || object_name)
        and public.can_view_story(s.id)
    );
$$;

revoke all on function public.can_access_media(text) from public;
grant execute on function public.can_access_media(text) to anon, authenticated;

drop policy if exists "Read linked profile avatars" on storage.objects;
create policy "Read linked profile avatars" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and public.can_access_media(name));

drop policy if exists "Upload own avatars" on storage.objects;
create policy "Upload own avatars" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Update own avatars" on storage.objects;
create policy "Update own avatars" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Delete own avatars" on storage.objects;
create policy "Delete own avatars" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Read visible post media" on storage.objects;
create policy "Read visible post media" on storage.objects
  for select to authenticated
  using (bucket_id = 'posts' and public.can_access_media(name));

drop policy if exists "Upload own post media" on storage.objects;
create policy "Upload own post media" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'posts' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Update own post media" on storage.objects;
create policy "Update own post media" on storage.objects
  for update to authenticated
  using (bucket_id = 'posts' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'posts' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Delete own post media" on storage.objects;
create policy "Delete own post media" on storage.objects
  for delete to authenticated
  using (bucket_id = 'posts' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Read visible videos" on storage.objects;
create policy "Read visible videos" on storage.objects
  for select to authenticated
  using (bucket_id = 'videos' and public.can_access_media(name));

drop policy if exists "Upload own videos" on storage.objects;
create policy "Upload own videos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Update own videos" on storage.objects;
create policy "Update own videos" on storage.objects
  for update to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Delete own videos" on storage.objects;
create policy "Delete own videos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);

notify pgrst, 'reload schema';
commit;
