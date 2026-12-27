-- Comment likes, replies aur photo comments. Dobara chalana safe hai.
begin;

alter table public.post_comments
  add column if not exists parent_id uuid references public.post_comments(id) on delete cascade,
  add column if not exists image_path text;

-- Sirf photo wala comment bhi allow ho
alter table public.post_comments drop constraint if exists post_comments_content_check;
alter table public.post_comments add constraint post_comments_content_check
  check (char_length(content) <= 1000 and (char_length(content) >= 1 or image_path is not null));
alter table public.post_comments drop constraint if exists post_comments_image_owner_check;
alter table public.post_comments add constraint post_comments_image_owner_check
  check (image_path is null or split_part(image_path, '/', 1) = owner::text);

create table if not exists public.post_comment_likes (
  comment_id uuid not null references public.post_comments(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);
alter table public.post_comment_likes enable row level security;
grant select, insert, delete on public.post_comment_likes to authenticated;

drop policy if exists "Comment likes readable" on public.post_comment_likes;
create policy "Comment likes readable" on public.post_comment_likes
  for select to authenticated
  using (exists (select 1 from public.post_comments c where c.id = comment_id));
drop policy if exists "Users like comments" on public.post_comment_likes;
create policy "Users like comments" on public.post_comment_likes
  for insert to authenticated
  with check (auth.uid() = user_id and public.is_active_user()
    and exists (select 1 from public.post_comments c where c.id = comment_id));
drop policy if exists "Users unlike comments" on public.post_comment_likes;
create policy "Users unlike comments" on public.post_comment_likes
  for delete to authenticated using (auth.uid() = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comment-images', 'comment-images', false, 5242880, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Comment images upload own" on storage.objects;
create policy "Comment images upload own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'comment-images' and (storage.foldername(name))[1] = auth.uid()::text and public.is_active_user());
drop policy if exists "Comment images read" on storage.objects;
create policy "Comment images read" on storage.objects
  for select to authenticated
  using (bucket_id = 'comment-images' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.post_comments c where c.image_path = storage.objects.name)
  ));
drop policy if exists "Comment images delete own" on storage.objects;
create policy "Comment images delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'comment-images' and (storage.foldername(name))[1] = auth.uid()::text);

commit;