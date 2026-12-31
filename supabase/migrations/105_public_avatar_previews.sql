-- Link previews (WhatsApp/Facebook/Telegram): bina login sirf PUBLIC active
-- profiles ki profile photo parhne ki ijazat. Private profiles band rehti hain.
drop policy if exists "Public profile photos for link previews" on storage.objects;
create policy "Public profile photos for link previews" on storage.objects
  for select to anon
  using (
    bucket_id in ('avatars', 'trelqo-media')
    and (storage.foldername(name))[2] = 'profile'
    and public.can_access_media(name)
  );
