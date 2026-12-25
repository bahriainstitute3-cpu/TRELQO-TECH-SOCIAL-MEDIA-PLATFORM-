begin;

-- The posts ownership column is `owner` (see the existing posts policies and
-- application insert payload). Keep inserts limited to the active auth user.
drop policy if exists "Users create own posts" on public.posts;
create policy "Users create own posts" on public.posts
  for insert to authenticated
  with check (owner = (select auth.uid()) and public.is_active_user());

grant insert on public.posts to authenticated;

notify pgrst, 'reload schema';
commit;
