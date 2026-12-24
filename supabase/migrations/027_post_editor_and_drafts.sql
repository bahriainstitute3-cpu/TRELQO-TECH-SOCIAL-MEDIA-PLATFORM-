begin;

alter table public.posts
  add column if not exists allow_comments boolean not null default true,
  add column if not exists allow_sharing boolean not null default true,
  add column if not exists allow_repost boolean not null default true,
  add column if not exists hide_like_count boolean not null default false,
  add column if not exists location text not null default '',
  add column if not exists alt_text text not null default '';

alter table public.posts drop constraint if exists posts_visibility_check;
alter table public.posts add constraint posts_visibility_check
  check (visibility in ('public', 'private', 'only_me'));

create or replace function public.can_view_post(target_post uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1
    from public.posts p
    join public.profiles owner_profile on owner_profile.id = p.owner
    where p.id = target_post
      and owner_profile.account_status = 'active'
      and public.is_active_user()
      and not exists (
        select 1 from public.blocked_users b
        where (b.user_id = auth.uid() and b.blocked_user_id = p.owner)
           or (b.user_id = p.owner and b.blocked_user_id = auth.uid())
      )
      and (
        p.owner = auth.uid()
        or (
          p.visibility <> 'only_me'
          and (
            (p.visibility = 'public' and not owner_profile.is_private)
            or exists (
              select 1 from public.follows f
              where f.follower = auth.uid() and f.followed = p.owner
            )
          )
        )
      )
  );
$$;

revoke all on function public.can_view_post(uuid) from public;
grant execute on function public.can_view_post(uuid) to anon, authenticated;

drop policy if exists "Users comment on visible posts" on public.post_comments;
create policy "Users comment on visible posts" on public.post_comments
  for insert to authenticated
  with check (
    auth.uid() = owner
    and public.is_active_user()
    and exists (
      select 1 from public.posts p
      where p.id = post_id and p.allow_comments and public.can_view_post(p.id)
    )
  );

drop policy if exists "Users create own reposts" on public.post_reposts;
drop policy if exists "Users create visible reposts" on public.post_reposts;
create policy "Users create visible reposts" on public.post_reposts
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.is_active_user()
    and exists (
      select 1 from public.posts p
      where p.id = post_id and p.allow_repost and public.can_view_post(p.id)
    )
  );

create or replace function public.assert_shared_post_allowed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if new.shared_post_id is not null and not exists (
    select 1 from public.posts p
    where p.id = new.shared_post_id
      and p.allow_sharing
      and public.can_view_post(p.id)
  ) then
    raise exception 'This post is not available to share';
  end if;
  return new;
end;
$$;

drop trigger if exists messages_shared_post_permissions on public.messages;
create trigger messages_shared_post_permissions
before insert or update of shared_post_id on public.messages
for each row execute function public.assert_shared_post_allowed();

drop policy if exists "Members create own stories" on public.stories;
create policy "Members create own stories" on public.stories
  for insert to authenticated
  with check (
    owner = auth.uid()
    and public.is_active_user()
    and (shared_post_id is null or exists (
      select 1 from public.posts p
      where p.id = shared_post_id and p.media_type = 'video'
        and p.allow_sharing and public.can_view_post(p.id)
    ))
  );

create table if not exists public.post_drafts (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  content text not null default '' check (char_length(content) <= 3000),
  visibility text not null default 'public' check (visibility in ('public', 'private', 'only_me')),
  allow_comments boolean not null default true,
  allow_sharing boolean not null default true,
  allow_repost boolean not null default true,
  allow_download boolean not null default false,
  hide_like_count boolean not null default false,
  location text not null default '' check (char_length(location) <= 160),
  alt_text text not null default '' check (char_length(alt_text) <= 500),
  cover_url text,
  media jsonb not null default '[]'::jsonb check (jsonb_typeof(media) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists post_drafts_owner_updated_idx
  on public.post_drafts (owner, updated_at desc);
alter table public.post_drafts enable row level security;
revoke all on public.post_drafts from public, anon;
grant select, insert, update, delete on public.post_drafts to authenticated;

drop policy if exists "Owners read own post drafts" on public.post_drafts;
create policy "Owners read own post drafts" on public.post_drafts
  for select to authenticated using (owner = auth.uid() and public.is_active_user());
drop policy if exists "Owners create own post drafts" on public.post_drafts;
create policy "Owners create own post drafts" on public.post_drafts
  for insert to authenticated with check (owner = auth.uid() and public.is_active_user());
drop policy if exists "Owners update own post drafts" on public.post_drafts;
create policy "Owners update own post drafts" on public.post_drafts
  for update to authenticated
  using (owner = auth.uid() and public.is_active_user())
  with check (owner = auth.uid() and public.is_active_user());
drop policy if exists "Owners delete own post drafts" on public.post_drafts;
create policy "Owners delete own post drafts" on public.post_drafts
  for delete to authenticated using (owner = auth.uid() and public.is_active_user());

drop policy if exists "Read own draft media" on storage.objects;
create policy "Read own draft media" on storage.objects
  for select to authenticated
  using (
    bucket_id in ('posts', 'videos')
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] = 'drafts'
  );

notify pgrst, 'reload schema';
commit;
