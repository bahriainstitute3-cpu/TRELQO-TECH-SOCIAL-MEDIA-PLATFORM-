begin;

-- Creator Studio drafts are private to their owner. This migration only adds a
-- new table and a new private bucket; existing feeds, rewards and policies are
-- not changed.
create table if not exists public.studio_drafts (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title text not null default '' check (char_length(title) <= 80),
  project jsonb not null check (jsonb_typeof(project) = 'object' and pg_column_size(project) < 200000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists studio_drafts_owner_updated_idx on public.studio_drafts (owner, updated_at desc);

alter table public.studio_drafts enable row level security;
revoke all on public.studio_drafts from public, anon;
grant select, insert, update, delete on public.studio_drafts to authenticated;

drop policy if exists "Owners manage own studio drafts" on public.studio_drafts;
create policy "Owners manage own studio drafts" on public.studio_drafts
  for all to authenticated
  using (owner = auth.uid() and public.is_active_user())
  with check (owner = auth.uid() and public.is_active_user());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('studio-drafts', 'studio-drafts', false, 52428800, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime',
  'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/ogg', 'audio/webm', 'audio/wav', 'audio/x-wav'
])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Owners manage own studio draft media" on storage.objects;
create policy "Owners manage own studio draft media" on storage.objects
  for all to authenticated
  using (bucket_id = 'studio-drafts' and (storage.foldername(name))[1] = auth.uid()::text and public.is_active_user())
  with check (bucket_id = 'studio-drafts' and (storage.foldername(name))[1] = auth.uid()::text and public.is_active_user());

notify pgrst, 'reload schema';
commit;
