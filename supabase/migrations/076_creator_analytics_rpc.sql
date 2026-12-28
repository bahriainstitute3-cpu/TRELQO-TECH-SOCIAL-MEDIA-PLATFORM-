begin;

create table if not exists public.follow_events (
  id bigint generated always as identity primary key,
  follower_id uuid not null references public.profiles(id) on delete cascade,
  followed_id uuid not null references public.profiles(id) on delete cascade,
  event_type text not null check (event_type in ('gained', 'lost')),
  created_at timestamptz not null default now(),
  check (follower_id <> followed_id)
);
create index if not exists follow_events_audience_day_idx
  on public.follow_events(followed_id, created_at desc);
alter table public.follow_events enable row level security;
revoke all on public.follow_events from anon, authenticated;

create or replace function public.record_follow_analytics_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.follow_events(follower_id, followed_id, event_type)
    values (new.follower, new.followed, 'gained');
    return new;
  elsif tg_op = 'DELETE' then
    insert into public.follow_events(follower_id, followed_id, event_type)
    values (old.follower, old.followed, 'lost');
    return old;
  end if;
  return null;
end;
$$;
drop trigger if exists follows_analytics_event on public.follows;
create trigger follows_analytics_event after insert or delete on public.follows
for each row execute function public.record_follow_analytics_event();

-- Restore the creator analytics RPC in projects where the original analytics
-- migration was not applied. The function only returns the signed-in user's
-- own metrics and keeps the same result shape used by CreatorAnalytics.
create or replace function public.get_creator_analytics(day_count integer default 30)
returns table(
  day date,
  total_followers bigint,
  followers_gained bigint,
  followers_lost bigint,
  net_follower_growth bigint,
  published_posts bigint,
  reel_posts bigint,
  photo_posts bigint,
  content_views bigint,
  video_views bigint,
  likes bigint,
  comments bigint,
  reposts bigint,
  saves bigint,
  profile_views bigint
)
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  with bounds as (
    select greatest(7, least(coalesce(day_count, 30), 90))::integer as days
  ), calendar as (
    select (timezone('utc', now())::date - offset_value)::date as metric_day
    from bounds, lateral generate_series(days - 1, 0, -1) offset_value
  ), owned_posts as (
    select p.id, p.created_at::date as created_day, p.media_type,
      coalesce(p.view_count, 0)::bigint as views
    from public.posts p, bounds
    where p.owner = auth.uid()
      and p.created_at >= (timezone('utc', now())::date - (bounds.days - 1))
  )
  select c.metric_day,
    (select count(*) from public.follows f where f.followed = auth.uid()),
    (select count(*) from public.follow_events fe
      where fe.followed_id = auth.uid() and fe.event_type = 'gained'
        and fe.created_at::date = c.metric_day),
    (select count(*) from public.follow_events fe
      where fe.followed_id = auth.uid() and fe.event_type = 'lost'
        and fe.created_at::date = c.metric_day),
    (select count(*) from public.follow_events fe
      where fe.followed_id = auth.uid() and fe.event_type = 'gained'
        and fe.created_at::date = c.metric_day)
      - (select count(*) from public.follow_events fe
        where fe.followed_id = auth.uid() and fe.event_type = 'lost'
          and fe.created_at::date = c.metric_day),
    count(p.id),
    count(p.id) filter (where p.media_type = 'video'),
    count(p.id) filter (where p.media_type <> 'video'),
    coalesce(sum(p.views), 0)::bigint,
    coalesce(sum(p.views) filter (where p.media_type = 'video'), 0)::bigint,
    (select count(*) from public.post_likes l
      join owned_posts op on op.id = l.post_id where op.created_day <= c.metric_day),
    (select count(*) from public.post_comments cm
      join owned_posts op on op.id = cm.post_id where op.created_day <= c.metric_day),
    (select count(*) from public.post_reposts rp
      join owned_posts op on op.id = rp.post_id where op.created_day <= c.metric_day),
    (select count(*) from public.saved_items si
      join owned_posts op on op.id = si.post_id where op.created_day <= c.metric_day),
    (select count(*) from public.profile_view_events pv
      where pv.profile_id = auth.uid() and pv.viewed_on = c.metric_day)
  from calendar c
  left join owned_posts p on p.created_day = c.metric_day
  where auth.uid() is not null and public.is_active_user()
  group by c.metric_day
  order by c.metric_day;
$$;

revoke all on function public.get_creator_analytics(integer) from public, anon;
grant execute on function public.get_creator_analytics(integer) to authenticated;

notify pgrst, 'reload schema';
commit;
