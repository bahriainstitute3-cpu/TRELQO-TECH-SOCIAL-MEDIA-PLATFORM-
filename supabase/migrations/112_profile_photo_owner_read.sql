begin;

-- Profile photos are uploaded with upsert: true, so Supabase Storage also needs
-- SELECT permission on the new file before the profile row points to it.
drop policy if exists "Owners read own profile photos" on storage.objects;
create policy "Owners read own profile photos" on storage.objects
  for select to authenticated
  using (
    bucket_id in ('avatars', 'trelqo-media')
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] = 'profile'
  );

notify pgrst, 'reload schema';
commit;
