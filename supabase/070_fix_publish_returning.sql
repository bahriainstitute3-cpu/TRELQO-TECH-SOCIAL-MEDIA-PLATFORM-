begin;

-- INSERT ... RETURNING (used by the app's publish calls) checks the SELECT
-- policy before can_view_post()/can_view_story() can see the new row, so
-- publishing failed with a row-level security error. Let owners read their own
-- rows by direct column checks. Visibility for other users is unchanged.
drop policy if exists "Owners read own posts" on public.posts;
create policy "Owners read own posts" on public.posts
  for select to authenticated using (owner = auth.uid() and public.is_active_user());

drop policy if exists "Owners read own active stories" on public.stories;
create policy "Owners read own active stories" on public.stories
  for select to authenticated using (owner = auth.uid() and expires_at > now() and public.is_active_user());

-- The app uploads post media with upsert: true. Supabase Storage then also
-- needs SELECT permission on the new object, which did not exist until a post
-- referenced it. Owners may read files inside their own folder only.
drop policy if exists "Owners read own post and video files" on storage.objects;
create policy "Owners read own post and video files" on storage.objects
  for select to authenticated
  using (bucket_id in ('posts', 'videos') and (storage.foldername(name))[1] = auth.uid()::text);

notify pgrst, 'reload schema';
commit;
