begin;

create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.profiles(id) on delete cascade,
  caption text not null default '' check (char_length(caption) <= 500),
  media_url text,
  media_type text check (media_type in ('image', 'video')),
  audio_url text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  constraint story_content_required check (media_url is not null or char_length(trim(caption)) > 0),
  constraint story_type_matches_media check ((media_url is null) = (media_type is null))
);

create index if not exists stories_active_created_idx
  on public.stories (expires_at, created_at desc, id desc);
create index if not exists stories_owner_active_idx
  on public.stories (owner, expires_at, created_at desc, id desc);

create or replace function public.can_view_story(target_story uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1 from public.stories s
    join public.profiles p on p.id = s.owner
    where s.id = target_story
      and s.expires_at > now()
      and p.account_status = 'active'
      and public.is_active_user()
      and not exists (
        select 1 from public.blocked_users b
        where (b.user_id = auth.uid() and b.blocked_user_id = s.owner)
           or (b.user_id = s.owner and b.blocked_user_id = auth.uid())
      )
      and (
        s.owner = auth.uid()
        or not p.is_private
        or exists (select 1 from public.follows f where f.follower = auth.uid() and f.followed = s.owner)
      )
  );
$$;

revoke all on function public.can_view_story(uuid) from public;
grant execute on function public.can_view_story(uuid) to authenticated;

alter table public.stories enable row level security;
revoke all on public.stories from anon;
grant select, insert, delete on public.stories to authenticated;

drop policy if exists "Visible stories are readable" on public.stories;
create policy "Visible stories are readable" on public.stories
  for select to authenticated using (public.can_view_story(id));
drop policy if exists "Members create own stories" on public.stories;
create policy "Members create own stories" on public.stories
  for insert to authenticated with check (owner = auth.uid() and public.is_active_user());
drop policy if exists "Members delete own stories" on public.stories;
create policy "Members delete own stories" on public.stories
  for delete to authenticated using (owner = auth.uid() and public.is_active_user());

create or replace function public.prepare_story()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if auth.uid() is null or new.owner <> auth.uid() or not public.is_active_user() then
    raise exception 'You can only publish a story for your active account';
  end if;
  if new.media_url is null and char_length(trim(coalesce(new.caption, ''))) = 0 then
    raise exception 'Add a photo, video, or status text';
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.expires_at := now() + interval '24 hours';
  end if;
  return new;
end;
$$;

drop trigger if exists stories_owner_guard on public.stories;
create trigger stories_owner_guard
before insert or update on public.stories
for each row execute function public.prepare_story();

create or replace function public.can_access_media(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select
    exists (
      select 1 from public.profiles p
      where right(p.avatar_url, length(object_name) + 1) = '/' || object_name
         or right(p.cover_url, length(object_name) + 1) = '/' || object_name
    )
    or exists (
      select 1 from public.posts p
      where right(p.media_url, length(object_name) + 1) = '/' || object_name
        and public.can_view_post(p.id)
    )
    or exists (
      select 1 from public.stories s
      where (right(s.media_url, length(object_name) + 1) = '/' || object_name
          or right(s.audio_url, length(object_name) + 1) = '/' || object_name)
        and public.can_view_story(s.id)
    );
$$;

drop policy if exists "Media follows post visibility" on storage.objects;
create policy "Media follows post and story visibility" on storage.objects
  for select to authenticated
  using (bucket_id = 'trelqo-media' and public.can_access_media(name));

update storage.buckets set
  allowed_mime_types = array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'video/mp4', 'video/webm',
    'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/x-wav'
  ]
where id = 'trelqo-media';

notify pgrst, 'reload schema';
commit;
