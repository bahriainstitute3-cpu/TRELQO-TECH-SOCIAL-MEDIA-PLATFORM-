create or replace function public.admin_review_verification_application(
  target_application uuid,
  decision text,
  decision_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  application_row public.verification_applications%rowtype;
  next_status text;
  clean_note text := left(btrim(coalesce(decision_note, '')), 2000);
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if decision not in ('approve', 'reject') then
    raise exception 'Decision must be approve or reject';
  end if;
  if decision = 'reject' and clean_note = '' then
    raise exception 'Add a reason before rejecting an application';
  end if;

  select * into application_row
  from public.verification_applications
  where id = target_application
  for update;
  if not found or application_row.status <> 'pending' then
    raise exception 'This application is no longer pending';
  end if;

  next_status := case when decision = 'approve' then 'approved' else 'rejected' end;
  update public.verification_applications
  set status = next_status,
      admin_note = nullif(clean_note, ''),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = target_application;

  if decision = 'approve' then
    update public.profiles
    set verification_badge = case when verification_badge is null then 'blue' else verification_badge end,
        verification_awarded_at = coalesce(verification_awarded_at, now())
    where id = application_row.user_id;
  end if;

  insert into public.verification_history(user_id, badge, action, actor_id, reason)
  values (application_row.user_id,
          case when decision = 'approve' then 'blue' else null end,
          next_status, auth.uid(), coalesce(nullif(clean_note, ''), 'Verification application reviewed'));

  insert into public.notifications(user_id, actor_id, kind, title, body, target_type, target_id)
  values (application_row.user_id, auth.uid(), 'system',
          case when decision = 'approve' then 'Verification approved' else 'Verification application update' end,
          left(case when decision = 'approve'
            then 'Your verification application was approved.'
            else 'Your verification application was declined. ' || clean_note end, 500),
          'verification', target_application::text);
end;
$$;

revoke all on function public.admin_review_verification_application(uuid, text, text) from public, anon;
grant execute on function public.admin_review_verification_application(uuid, text, text) to authenticated;

alter table public.verification_applications
  add column if not exists consent_confirmed boolean not null default false;

create table if not exists public.follow_events (
  id bigint generated always as identity primary key,
  follower_id uuid not null references public.profiles(id) on delete cascade,
  followed_id uuid not null references public.profiles(id) on delete cascade,
  event_type text not null check (event_type in ('gained', 'lost')),
  created_at timestamptz not null default now(),
  check (follower_id <> followed_id)
);
create index if not exists follow_events_audience_day_idx on public.follow_events(followed_id, created_at desc);
alter table public.follow_events enable row level security;
revoke all on public.follow_events from anon, authenticated;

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
    select p.id, p.created_at::date as created_day, p.media_type, coalesce(p.view_count, 0)::bigint as views
    from public.posts p, bounds
    where p.owner = auth.uid()
      and p.created_at >= (timezone('utc', now())::date - (bounds.days - 1))
  )
  select c.metric_day,
    (select count(*) from public.follows f where f.followed = auth.uid()),
    (select count(*) from public.follow_events fe where fe.followed_id = auth.uid() and fe.event_type = 'gained' and fe.created_at::date = c.metric_day),
    (select count(*) from public.follow_events fe where fe.followed_id = auth.uid() and fe.event_type = 'lost' and fe.created_at::date = c.metric_day),
    (select count(*) from public.follow_events fe where fe.followed_id = auth.uid() and fe.event_type = 'gained' and fe.created_at::date = c.metric_day)
      - (select count(*) from public.follow_events fe where fe.followed_id = auth.uid() and fe.event_type = 'lost' and fe.created_at::date = c.metric_day),
    count(p.id),
    count(p.id) filter (where p.media_type = 'video'),
    count(p.id) filter (where p.media_type <> 'video'),
    coalesce(sum(p.views), 0)::bigint,
    coalesce(sum(p.views) filter (where p.media_type = 'video'), 0)::bigint,
    (select count(*) from public.post_likes l join owned_posts op on op.id = l.post_id where op.created_day <= c.metric_day),
    (select count(*) from public.post_comments cm join owned_posts op on op.id = cm.post_id where op.created_day <= c.metric_day),
    (select count(*) from public.post_reposts rp join owned_posts op on op.id = rp.post_id where op.created_day <= c.metric_day),
    (select count(*) from public.saved_items si join owned_posts op on op.id = si.post_id where op.created_day <= c.metric_day),
    (select count(*) from public.profile_view_events pv where pv.profile_id = auth.uid() and pv.viewed_on = c.metric_day)
  from calendar c
  left join owned_posts p on p.created_day = c.metric_day
  where auth.uid() is not null and public.is_active_user()
  group by c.metric_day
  order by c.metric_day;
$$;

create or replace function public.record_follow_analytics_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.follow_events(follower_id, followed_id, event_type) values (new.follower, new.followed, 'gained');
    return new;
  elsif tg_op = 'DELETE' then
    insert into public.follow_events(follower_id, followed_id, event_type) values (old.follower, old.followed, 'lost');
    return old;
  end if;
  return null;
end;
$$;
drop trigger if exists follows_analytics_event on public.follows;
create trigger follows_analytics_event after insert or delete on public.follows
for each row execute function public.record_follow_analytics_event();

revoke all on function public.get_creator_analytics(integer) from public, anon;
grant execute on function public.get_creator_analytics(integer) to authenticated;

alter table public.reports
  add column if not exists category text not null default 'Other',
  add column if not exists subcategory text not null default '',
  add column if not exists explanation text not null default '';
alter table public.support_tickets
  add column if not exists email_delivery_status text not null default 'pending'
    check (email_delivery_status in ('pending', 'sent', 'failed')),
  add column if not exists email_last_attempt_at timestamptz,
  add column if not exists email_delivery_error text not null default '',
  add column if not exists client_submission_id uuid;
create unique index if not exists support_ticket_submission_once_idx
  on public.support_tickets(user_id, client_submission_id) where client_submission_id is not null;

create or replace function public.admin_search_users(
  search_text text default '',
  status_filter text default 'all',
  verified_filter text default 'all',
  privacy_filter text default 'all',
  minimum_followers integer default null,
  maximum_followers integer default null,
  sort_key text default 'recent',
  descending boolean default true,
  page_limit integer default 50,
  page_offset integer default 0
)
returns table(
  id uuid, username text, name text, email text, role text, account_status text,
  is_private boolean, verification_badge text, created_at timestamptz,
  follower_count bigint, following_count bigint, post_count bigint,
  content_views bigint, like_count bigint, last_active_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
set row_security = off
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return query
  with stats as (
    select p.id,
      (select count(*) from public.follows f where f.followed = p.id) as followers,
      (select count(*) from public.follows f where f.follower = p.id) as following,
      (select count(*) from public.posts po where po.owner = p.id) as posts,
      (select coalesce(sum(po.view_count), 0)::bigint from public.posts po where po.owner = p.id) as views,
      (select count(*) from public.post_likes pl join public.posts po on po.id = pl.post_id where po.owner = p.id) as likes
    from public.profiles p
  ), candidates as (
    select p.id, p.username::text, p.name::text, u.email::text, p.role::text, p.account_status::text,
      p.is_private, p.verification_badge::text, p.created_at,
      s.followers, s.following, s.posts, s.views, s.likes, u.last_sign_in_at,
      lower(coalesce(p.username, '') || ' ' || coalesce(p.name, '') || ' ' || coalesce(u.email, '') || ' ' || p.id::text) as search_blob
    from public.profiles p
    join auth.users u on u.id = p.id
    join stats s on s.id = p.id
  )
  select c.id, c.username, c.name, c.email, c.role, c.account_status, c.is_private, c.verification_badge, c.created_at,
    c.followers, c.following, c.posts, c.views, c.likes, c.last_sign_in_at
  from candidates c
  where (coalesce(trim(search_text), '') = '' or c.search_blob like '%' || lower(trim(search_text)) || '%')
    and (status_filter = 'all' or c.account_status = status_filter)
    and (verified_filter = 'all' or (verified_filter = 'verified' and c.verification_badge is not null) or (verified_filter = 'unverified' and c.verification_badge is null))
    and (privacy_filter = 'all' or (privacy_filter = 'private' and c.is_private) or (privacy_filter = 'public' and not c.is_private))
    and (minimum_followers is null or c.followers >= minimum_followers)
    and (maximum_followers is null or c.followers <= maximum_followers)
  order by
    case when sort_key = 'followers' and descending then c.followers end desc nulls last,
    case when sort_key = 'followers' and not descending then c.followers end asc nulls last,
    case when sort_key = 'following' and descending then c.following end desc nulls last,
    case when sort_key = 'following' and not descending then c.following end asc nulls last,
    case when sort_key = 'posts' and descending then c.posts end desc nulls last,
    case when sort_key = 'posts' and not descending then c.posts end asc nulls last,
    case when sort_key = 'views' and descending then c.views end desc nulls last,
    case when sort_key = 'views' and not descending then c.views end asc nulls last,
    case when sort_key = 'likes' and descending then c.likes end desc nulls last,
    case when sort_key = 'likes' and not descending then c.likes end asc nulls last,
    case when sort_key = 'active' and descending then c.last_sign_in_at end desc nulls last,
    case when sort_key = 'active' and not descending then c.last_sign_in_at end asc nulls last,
    case when sort_key = 'oldest' then c.created_at end asc nulls last,
    case when sort_key <> 'oldest' and sort_key = 'recent' and descending then c.created_at end desc nulls last,
    case when sort_key = 'recent' and not descending then c.created_at end asc nulls last,
    c.id
  limit greatest(1, least(coalesce(page_limit, 50), 100))
  offset greatest(coalesce(page_offset, 0), 0);
end;
$$;
revoke all on function public.admin_search_users(text,text,text,text,integer,integer,text,boolean,integer,integer) from public, anon;
grant execute on function public.admin_search_users(text,text,text,text,integer,integer,text,boolean,integer,integer) to authenticated;
