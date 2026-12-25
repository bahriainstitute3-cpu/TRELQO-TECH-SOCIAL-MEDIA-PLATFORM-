begin;

create index if not exists posts_reel_discovery_idx
  on public.posts (created_at desc, id desc)
  where media_type = 'video' and media_url is not null;
create index if not exists reel_events_user_post_time_idx
  on public.reel_events (user_id, post_id, created_at desc);
create index if not exists recommendation_events_user_post_time_idx
  on public.recommendation_events (user_id, post_id, created_at desc);

-- One authenticated, privacy-aware source for all Reels tabs. Ranking signals
-- are computed from existing recommendation events and public interactions.
drop function if exists public.get_reel_feed(integer, text, timestamptz, uuid);

create function public.get_reel_feed(
  p_limit integer default 10,
  p_mode text default 'for_you',
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_offset integer default 0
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
language plpgsql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'An active TRELQO account is required' using errcode = '42501';
  end if;
  if p_mode not in ('for_you', 'following', 'trending', 'newest') then
    raise exception 'Invalid reel feed' using errcode = '22023';
  end if;

  return query
  with candidates as (
    select p.id, p.owner, p.content, p.media_url, p.media_type, p.created_at,
      coalesce(p.view_count, 0)::integer as view_count,
      (select count(*) from public.post_likes l where l.post_id = p.id) as like_count,
      (select count(*) from public.post_comments c where c.post_id = p.id) as comment_count,
      (select count(*) from public.post_reposts r where r.post_id = p.id) as repost_count,
      pr.name as owner_name, pr.avatar_url as owner_avatar_url,
      exists(select 1 from public.follows f where f.follower = auth.uid() and f.followed = p.owner) as is_following,
      coalesce((select sum(ui.score) from public.user_interests ui
        join lateral regexp_matches(coalesce(p.content, ''), '#([a-zA-Z0-9_]{1,64})', 'g') h(tag) on lower(h.tag[1]) = lower(ui.interest)
        where ui.user_id = auth.uid()), 0) as interest_score,
      coalesce((select sum(case e.event_type when 'complete' then 3.0 when 'rewatch' then 3.5 when 'watch' then greatest(0.2, e.completion_pct / 35.0) when 'skip' then -1.5 else 0 end)
        from public.recommendation_events e join public.posts seen on seen.id = e.post_id
        where e.user_id = auth.uid() and seen.owner = p.owner and e.created_at > now() - interval '90 days'
          and e.event_type in ('watch','complete','rewatch','skip')), 0) as creator_affinity,
      (select count(*) from public.post_likes l where l.post_id = p.id and l.user_id = auth.uid()) as viewer_liked,
      (select count(*) from public.post_reposts r where r.post_id = p.id and r.user_id = auth.uid()) as viewer_shared,
      (select count(*) from public.saved_items s where s.post_id = p.id and s.user_id = auth.uid()) as viewer_saved,
      coalesce((select sum(e.watch_ms) from public.recommendation_events e where e.user_id = auth.uid() and e.post_id = p.id and e.created_at > now() - interval '90 days'), 0) as viewer_watch_ms,
      coalesce((select max(e.completion_pct) from public.recommendation_events e where e.user_id = auth.uid() and e.post_id = p.id and e.created_at > now() - interval '90 days'), 0) as viewer_completion,
      coalesce((select count(*) from public.recommendation_events e where e.user_id = auth.uid() and e.post_id = p.id and e.event_type = 'rewatch' and e.created_at > now() - interval '90 days'), 0) as viewer_rewatches,
      coalesce((select sum(case re.event when 'like' then 1.0 when 'comment' then 1.4 when 'save' then 1.8 when 'share' then 2.2 when 'repost' then 2.0 else 0.15 end)
        from public.reel_events re where re.user_id = auth.uid() and re.post_id = p.id and re.created_at > now() - interval '90 days'), 0) as viewer_interaction_score,
      greatest(0, extract(epoch from (now() - p.created_at)) / 3600.0) as age_hours
    from public.posts p
    join public.profiles pr on pr.id = p.owner
    where p.media_type = 'video' and p.media_url is not null
      and pr.account_status = 'active'
      and public.can_view_post(p.id)
      and (p_mode <> 'following' or (p.owner <> auth.uid() and exists(
        select 1 from public.follows f where f.follower = auth.uid() and f.followed = p.owner)))
      and not exists(select 1 from public.recommendation_feedback rf where rf.user_id = auth.uid()
        and ((rf.feedback_type = 'not_interested' and rf.post_id = p.id)
          or (rf.feedback_type = 'hide_creator' and rf.creator_id = p.owner)
          or (rf.feedback_type = 'mute_hashtag' and exists(
            select 1 from regexp_matches(coalesce(p.content, ''), '#([a-zA-Z0-9_]{1,64})', 'g') h(tag)
            where lower(h.tag[1]) = lower(rf.hashtag)))))
  ), scored as (
    select c.*,
      (c.like_count * 2.5 + c.comment_count * 4.0 + c.repost_count * 4.5 + least(c.view_count, 100000) / 300.0) as popularity,
      (c.interest_score * 3.0 + c.creator_affinity * 1.4 + case when c.is_following then 1.8 else 0 end
        + c.viewer_liked * 1.5 + c.viewer_shared * 2.5 + c.viewer_saved * 2.0
        + least(c.viewer_watch_ms / 10000.0, 3.0) + c.viewer_completion / 35.0 + c.viewer_rewatches * 2.0
        + c.viewer_interaction_score) as personal_score
    from candidates c
  ), diversified as (
    select s.*, row_number() over(partition by s.owner order by
      case when p_mode = 'newest' then 0 else s.personal_score + s.popularity / (1 + s.age_hours / 18.0) end desc,
      s.created_at desc, s.id desc) as creator_slot
    from scored s
    where p_before is null or s.created_at < p_before or (p_before_id is not null and s.created_at = p_before and s.id < p_before_id)
  )
  select d.id, d.owner, d.content, d.media_url, d.media_type, d.created_at, d.view_count,
    d.like_count, d.comment_count, d.repost_count, d.owner_name, d.owner_avatar_url
  from diversified d
  order by
    case when p_mode = 'newest' then 0 else 1 end,
    case when p_mode = 'newest' then 0 else d.creator_slot end,
    case when p_mode = 'newest' then d.created_at end desc,
    case when p_mode = 'newest' then d.id end desc,
    case when p_mode = 'following' then d.is_following::integer else 0 end desc,
    case when p_mode = 'trending' then d.popularity / (1 + d.age_hours / 8.0) end desc,
    case when p_mode = 'for_you' then d.personal_score + d.popularity / (1 + d.age_hours / 18.0) end desc,
    d.created_at desc, d.id desc
  offset greatest(0, least(coalesce(p_offset, 0), 100000))
  limit greatest(1, least(coalesce(p_limit, 10), 30));
end;
$$;

revoke all on function public.get_reel_feed(integer, text, timestamptz, uuid, integer) from public, anon;
grant execute on function public.get_reel_feed(integer, text, timestamptz, uuid, integer) to authenticated;

commit;
