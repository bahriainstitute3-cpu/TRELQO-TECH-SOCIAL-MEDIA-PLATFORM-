-- Prerequisite: run 001_privacy_security.sql after platform.sql and trelqo_tech.sql.
-- Keep the visibility helper available when this file is run by itself. The
-- full RLS policies still come from 001_privacy_security.sql.
begin;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select auth.uid() is not null and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.account_status = 'active'
  );
$$;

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
    join public.profiles op on op.id = p.owner
    where p.id = target_post
      and op.account_status = 'active'
      and public.is_active_user()
      and not exists (
        select 1 from public.blocked_users b
        where (b.user_id = auth.uid() and b.blocked_user_id = p.owner)
           or (b.user_id = p.owner and b.blocked_user_id = auth.uid())
      )
      and (
        p.owner = auth.uid()
        or not exists (select 1 from public.profiles tp where tp.id = p.owner and tp.is_private)
        or exists (select 1 from public.follows f where f.follower = auth.uid() and f.followed = p.owner)
      )
  );
$$;

revoke all on function public.is_active_user() from public;
grant execute on function public.is_active_user() to anon, authenticated;
revoke all on function public.can_view_post(uuid) from public;
grant execute on function public.can_view_post(uuid) to anon, authenticated;

create table if not exists public.reel_events (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  event text not null check (event in ('view', 'like', 'comment', 'save', 'share', 'repost')),
  weight numeric(4, 2) not null default 1,
  created_at timestamptz not null default now()
);

create index if not exists reel_events_user_time_idx on public.reel_events (user_id, created_at desc);
create index if not exists reel_events_post_idx on public.reel_events (post_id, event);

alter table public.reel_events enable row level security;

drop policy if exists "Users read own reel events" on public.reel_events;
create policy "Users read own reel events" on public.reel_events
  for select to authenticated using (user_id = auth.uid());

revoke all on public.reel_events from anon, authenticated;
grant select on public.reel_events to authenticated;

create or replace function public.record_reel_event(target_post uuid, event_name text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  if event_name not in ('view', 'like', 'comment', 'save', 'share', 'repost') then
    return;
  end if;
  if not public.can_view_post(target_post) then
    return;
  end if;
  insert into public.reel_events (user_id, post_id, event)
  values (auth.uid(), target_post, event_name);
end;
$$;

create or replace function public.reel_event_like()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  perform public.record_reel_event(new.post_id, 'like');
  return new;
end;
$$;

create or replace function public.reel_event_comment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  perform public.record_reel_event(new.post_id, 'comment');
  return new;
end;
$$;

create or replace function public.reel_event_repost()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  perform public.record_reel_event(new.post_id, 'repost');
  return new;
end;
$$;

create or replace function public.reel_event_view()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  perform public.record_reel_event(new.post_id, 'view');
  return new;
end;
$$;

create or replace function public.reel_event_save()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if new.post_id is not null then
    perform public.record_reel_event(new.post_id, 'save');
  end if;
  return new;
end;
$$;

create or replace function public.reel_event_share()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if new.shared_post_id is not null then
    perform public.record_reel_event(new.shared_post_id, 'share');
  end if;
  return new;
end;
$$;

drop trigger if exists reel_events_like_guard on public.post_likes;
create trigger reel_events_like_guard
after insert on public.post_likes
for each row execute function public.reel_event_like();

drop trigger if exists reel_events_comment_guard on public.post_comments;
create trigger reel_events_comment_guard
after insert on public.post_comments
for each row execute function public.reel_event_comment();

drop trigger if exists reel_events_repost_guard on public.post_reposts;
create trigger reel_events_repost_guard
after insert on public.post_reposts
for each row execute function public.reel_event_repost();

drop trigger if exists reel_events_view_guard on public.post_views;
create trigger reel_events_view_guard
after insert on public.post_views
for each row execute function public.reel_event_view();

drop trigger if exists reel_events_save_guard on public.saved_items;
create trigger reel_events_save_guard
after insert on public.saved_items
for each row execute function public.reel_event_save();

drop trigger if exists reel_events_share_guard on public.messages;
create trigger reel_events_share_guard
after insert on public.messages
for each row execute function public.reel_event_share();

create or replace function public.get_reel_candidates(p_limit integer default 100)
returns table (
  id uuid,
  owner uuid,
  content text,
  media_url text,
  media_type text,
  created_at timestamptz,
  view_count integer,
  like_count bigint,
  comment_count bigint,
  repost_count bigint,
  owner_name text,
  owner_avatar_url text
)
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select
    p.id,
    p.owner,
    p.content,
    p.media_url,
    p.media_type,
    p.created_at,
    coalesce(p.view_count, 0)::integer,
    (select count(*) from public.post_likes l where l.post_id = p.id),
    (select count(*) from public.post_comments c where c.post_id = p.id),
    (select count(*) from public.post_reposts r where r.post_id = p.id),
    pr.name,
    pr.avatar_url
  from public.posts p
  join public.profiles pr on pr.id = p.owner
  where public.can_view_post(p.id)
    and p.media_type = 'video'
    and p.media_url is not null
    and exists (select 1 from public.profiles op where op.id = p.owner and op.account_status = 'active')
  order by p.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 200));
$$;

create or replace function public.get_reel_feed(
  p_limit integer default 20,
  p_mode text default 'for_you',
  p_before timestamptz default null,
  p_before_id uuid default null
)
returns table (
  id uuid,
  owner uuid,
  content text,
  media_url text,
  media_type text,
  created_at timestamptz,
  view_count integer,
  like_count bigint,
  comment_count bigint,
  repost_count bigint,
  owner_name text,
  owner_avatar_url text
)
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  with ranked as (
    select
      p.id,
      p.owner,
      p.content,
      p.media_url,
      p.media_type,
      p.created_at,
      coalesce(p.view_count, 0)::integer as view_count,
      (select count(*) from public.post_likes l where l.post_id = p.id) as like_count,
      (select count(*) from public.post_comments c where c.post_id = p.id) as comment_count,
      (select count(*) from public.post_reposts r where r.post_id = p.id) as repost_count,
      pr.name as owner_name,
      pr.avatar_url as owner_avatar_url,
      exists (
        select 1 from public.follows f
        where f.follower = auth.uid() and f.followed = p.owner
      ) as is_following,
      (
        (select count(*) from public.post_likes l where l.post_id = p.id) * 3
        + (select count(*) from public.post_comments c where c.post_id = p.id) * 5
        + least(coalesce(p.view_count, 0), 100000)::numeric / 1000
      ) as score
    from public.posts p
    join public.profiles pr on pr.id = p.owner
    where public.can_view_post(p.id)
      and p.media_type = 'video'
      and p.media_url is not null
      and exists (select 1 from public.profiles op where op.id = p.owner and op.account_status = 'active')
      and (p_mode <> 'following' or exists (
        select 1 from public.follows f
        where f.follower = auth.uid() and f.followed = p.owner
      ))
      and (
        p_before is null
        or p.created_at < p_before
        or (p_before_id is not null and p.created_at = p_before and p.id < p_before_id)
      )
  )
  select id, owner, content, media_url, media_type, created_at, view_count,
         like_count, comment_count, repost_count, owner_name, owner_avatar_url
  from ranked
  order by is_following desc, score desc, created_at desc, id desc
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

revoke all on function public.get_reel_candidates(integer) from public;
revoke all on function public.get_reel_feed(integer, text, timestamptz, uuid) from public;
grant execute on function public.get_reel_candidates(integer) to authenticated;
grant execute on function public.get_reel_feed(integer, text, timestamptz, uuid) to authenticated;

commit;
