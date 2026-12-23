begin;

-- Restore the authenticated owner policy used by post and reel publishing.
drop policy if exists "Users create own posts" on public.posts;
create policy "Users create own posts" on public.posts
  for insert to authenticated
  with check (owner = auth.uid() and public.is_active_user());

grant insert on public.posts to authenticated;

notify pgrst, 'reload schema';
commit;
