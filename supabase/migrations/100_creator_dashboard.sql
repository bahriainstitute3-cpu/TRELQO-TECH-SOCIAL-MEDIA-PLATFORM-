begin;
create or replace function public.get_creator_dashboard(p_from date, p_to date)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp set row_security = off set timezone = 'UTC' as $$
declare
  me uuid := auth.uid();
  span integer := p_to - p_from + 1;
  result jsonb;
begin
  if me is null or not public.is_active_user() then raise exception 'Sign in required' using errcode = '42501'; end if;
  if span is null or span < 1 or span > 366 then raise exception 'Choose a range of 1 to 366 days'; end if;

  with mine as (
    select * from posts where owner = me
  ), ev(day, kind, post_id) as (
    select v.viewed_at::date, 'views', v.post_id from post_views v join mine m on m.id = v.post_id where v.viewer_id <> me
    union all select l.created_at::date, 'likes', l.post_id from post_likes l join mine m on m.id = l.post_id where l.user_id <> me
    union all select c.created_at::date, 'comments', c.post_id from post_comments c join mine m on m.id = c.post_id where c.owner <> me
    union all select s.created_at::date, 'saves', s.post_id from saved_items s join mine m on m.id = s.post_id where s.user_id <> me
    union all select x.created_at::date, 'shares', x.shared_post_id from messages x join mine m on m.id = x.shared_post_id where x.sender <> me
    union all select f.created_at::date, 'gained', null from follow_events f where f.followed_id = me and f.event_type = 'gained'
    union all select f.created_at::date, 'lost', null from follow_events f where f.followed_id = me and f.event_type = 'lost'
    union all select p.viewed_on, 'visits', null from profile_view_events p where p.profile_id = me
    union all select m.created_at::date, case when m.media_type = 'video' and m.media_url is not null then 'reels' else 'posts' end, m.id from mine m
  ), daily as (
    select d::date as day,
      count(*) filter (where kind = 'views') as views, count(*) filter (where kind = 'likes') as likes,
      count(*) filter (where kind = 'comments') as comments, count(*) filter (where kind = 'saves') as saves,
      count(*) filter (where kind = 'shares') as shares, count(*) filter (where kind = 'gained') as gained,
      count(*) filter (where kind = 'lost') as lost, count(*) filter (where kind = 'visits') as visits,
      count(*) filter (where kind = 'posts') as posts, count(*) filter (where kind = 'reels') as reels
    from generate_series((p_from - span)::timestamp, p_to::timestamp, interval '1 day') d
    left join ev on ev.day = d::date
    group by d
  ), totals as (
    select post_id, count(*) filter (where kind = 'views') as views, count(*) filter (where kind = 'likes') as likes,
      count(*) filter (where kind = 'comments') as comments, count(*) filter (where kind = 'saves') as saves,
      count(*) filter (where kind = 'shares') as shares
    from ev where post_id is not null and day between p_from and p_to group by post_id
  ), watch as (
    select r.post_id, r.user_id, max(r.watch_ms) as ms,
      max(case when r.event_type = 'complete' then 100 else r.completion_pct end) as pct
    from recommendation_events r join mine m on m.id = r.post_id
    where r.user_id <> me and r.event_type in ('watch', 'complete', 'rewatch', 'skip')
      and r.created_at::date between p_from and p_to
    group by r.post_id, r.user_id
  ), retention as (
    select post_id, count(*) as watchers, round(avg(ms) / 1000.0, 1) as avg_watch, round(sum(ms) / 1000.0, 1) as total_watch,
      round(100.0 * count(*) filter (where pct >= 25) / count(*), 1) as r25,
      round(100.0 * count(*) filter (where pct >= 50) / count(*), 1) as r50,
      round(100.0 * count(*) filter (where pct >= 75) / count(*), 1) as r75,
      round(100.0 * count(*) filter (where pct >= 99) / count(*), 1) as completion
    from watch group by post_id
  )
  select jsonb_build_object(
    'followers', (select count(*) from follows where followed = me),
    'daily', (select jsonb_agg(to_jsonb(daily) order by day) from daily),
    'content', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'views', coalesce(t.views, 0), 'likes', coalesce(t.likes, 0),
        'comments', coalesce(t.comments, 0), 'saves', coalesce(t.saves, 0), 'shares', coalesce(t.shares, 0),
        'watchers', coalesce(r.watchers, 0), 'avg_watch', r.avg_watch, 'total_watch', r.total_watch,
        'completion', r.completion, 'r25', r.r25, 'r50', r.r50, 'r75', r.r75))
      from mine m left join totals t on t.post_id = m.id left join retention r on r.post_id = m.id), '[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke all on function public.get_creator_dashboard(date, date) from public, anon;
grant execute on function public.get_creator_dashboard(date, date) to authenticated;
notify pgrst, 'reload schema';
commit;
