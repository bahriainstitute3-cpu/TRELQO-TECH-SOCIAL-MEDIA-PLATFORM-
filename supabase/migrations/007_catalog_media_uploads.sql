begin;

-- Catalog images, videos and PDFs are public to read; only the backend-verified
-- administrator may upload, replace or remove catalog media.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'trelqo-catalog',
  'trelqo-catalog',
  true,
  52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'application/pdf']
)
on conflict (id) do update set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Catalog media is public" on storage.objects;
create policy "Catalog media is public" on storage.objects
  for select using (bucket_id = 'trelqo-catalog');

drop policy if exists "Only admin uploads catalog media" on storage.objects;
create policy "Only admin uploads catalog media" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'trelqo-catalog' and public.is_admin());

drop policy if exists "Only admin updates catalog media" on storage.objects;
create policy "Only admin updates catalog media" on storage.objects
  for update to authenticated
  using (bucket_id = 'trelqo-catalog' and public.is_admin())
  with check (bucket_id = 'trelqo-catalog' and public.is_admin());

drop policy if exists "Only admin deletes catalog media" on storage.objects;
create policy "Only admin deletes catalog media" on storage.objects
  for delete to authenticated
  using (bucket_id = 'trelqo-catalog' and public.is_admin());

commit;
