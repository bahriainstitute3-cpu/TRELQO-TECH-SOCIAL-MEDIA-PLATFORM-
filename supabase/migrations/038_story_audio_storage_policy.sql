begin;

-- Story audio remains in the existing private legacy media bucket. Scope
-- write access to the authenticated owner's /stories/ folder so the client
-- can upload, resume, and clean up its own story audio without opening the
-- bucket to public writes.
drop policy if exists "Upload own story audio" on storage.objects;
create policy "Upload own story audio" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'trelqo-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] = 'stories'
    and coalesce(metadata->>'mimetype', '') in ('audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/x-wav')
    and public.is_active_user()
  );

drop policy if exists "Resume own story audio upload" on storage.objects;
create policy "Resume own story audio upload" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'trelqo-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] = 'stories'
    and coalesce(metadata->>'mimetype', '') in ('audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/x-wav')
    and public.is_active_user()
  )
  with check (
    bucket_id = 'trelqo-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] = 'stories'
    and coalesce(metadata->>'mimetype', '') in ('audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/x-wav')
    and public.is_active_user()
  );

drop policy if exists "Read own pending story audio" on storage.objects;
create policy "Read own pending story audio" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'trelqo-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] = 'stories'
    and public.is_active_user()
  );

drop policy if exists "Delete own story audio" on storage.objects;
create policy "Delete own story audio" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'trelqo-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] = 'stories'
    and public.is_active_user()
  );

notify pgrst, 'reload schema';
commit;
