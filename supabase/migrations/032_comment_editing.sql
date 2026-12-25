begin;

grant update (content) on public.post_comments to authenticated;

drop policy if exists "Users edit own comments on visible posts" on public.post_comments;
create policy "Users edit own comments on visible posts" on public.post_comments
  for update to authenticated
  using (
    auth.uid() = owner
    and public.is_active_user()
    and exists (
      select 1 from public.posts p
      where p.id = post_id and p.allow_comments and public.can_view_post(p.id)
    )
  )
  with check (
    auth.uid() = owner
    and public.is_active_user()
    and char_length(btrim(content)) between 1 and 1000
    and exists (
      select 1 from public.posts p
      where p.id = post_id and p.allow_comments and public.can_view_post(p.id)
    )
  );

commit;
