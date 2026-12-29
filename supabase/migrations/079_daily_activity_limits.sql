begin;
-- A log is needed: unfollowing or deleting a post must not give the allowance back.
create table if not exists public.activity_log (
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('follow','media_post')),
  target_id uuid not null,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists activity_log_user_idx on public.activity_log (user_id, kind, created_at desc);
alter table public.activity_log enable row level security;
revoke all on public.activity_log from public, anon, authenticated;

create or replace function public.use_allowance(p_kind text, p_target uuid, p_limit int, p_message text)
returns void language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare me uuid := auth.uid(); since timestamptz;
begin
  -- one request at a time per user and kind, so parallel requests cannot slip through
  perform pg_advisory_xact_lock(hashtextextended(me::text || p_kind, 0));
  since := clock_timestamp() - interval '24 hours';
  if exists (select 1 from public.activity_log where user_id = me and kind = p_kind and target_id = p_target and created_at > since) then
    return;
  end if;
  if (select count(*) from public.activity_log where user_id = me and kind = p_kind and created_at > since) >= p_limit then
    raise exception '%', p_message using errcode = 'P0001';
  end if;
  insert into public.activity_log (user_id, kind, target_id) values (me, p_kind, p_target);
end $$;
revoke all on function public.use_allowance(text, uuid, int, text) from public, anon, authenticated;

create or replace function public.limit_follows() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare row_data jsonb := to_jsonb(new); actor text; target text;
begin
  actor := coalesce(row_data->>'follower', row_data->>'requester');
  target := coalesce(row_data->>'followed', row_data->>'target');
  -- accepting someone else's request is not a follow by the person accepting
  if auth.uid()::text = actor and (tg_table_name = 'follows' or row_data->>'status' = 'pending') then
    perform public.use_allowance('follow', target::uuid, 10,
      'You''ve reached your daily follow limit. You can follow more accounts when your limit resets.');
  end if;
  return null;
end $$;
drop trigger if exists follows_daily_limit on public.follows;
create trigger follows_daily_limit after insert on public.follows for each row execute function public.limit_follows();
drop trigger if exists follow_requests_daily_limit on public.follow_requests;
create trigger follow_requests_daily_limit after insert or update of status on public.follow_requests
  for each row execute function public.limit_follows();

create or replace function public.has_media(p jsonb) returns boolean language sql immutable as $$
  select coalesce(p->>'media_url','') <> '' or coalesce(p->>'media_urls','') not in ('', '[]', '{}');
$$;
create or replace function public.limit_media_posts() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.has_media(to_jsonb(new)) then return null; end if;
  if tg_op = 'UPDATE' then
    if public.has_media(to_jsonb(old)) then return null; end if;
  end if;
  perform public.use_allowance('media_post', new.id, 3,
    'You''ve reached your daily image/video posting limit. You can publish another image or video when your allowance resets.');
  return null;
end $$;
drop trigger if exists posts_daily_media_limit on public.posts;
create trigger posts_daily_media_limit after insert or update on public.posts
  for each row execute function public.limit_media_posts();

create or replace function public.my_activity_limits() returns jsonb
language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select jsonb_build_object(
    'follow', count(*) filter (where kind = 'follow'),
    'media_post', count(*) filter (where kind = 'media_post'))
  from public.activity_log where user_id = auth.uid() and created_at > now() - interval '24 hours';
$$;
revoke all on function public.my_activity_limits() from public, anon;
grant execute on function public.my_activity_limits() to authenticated;
notify pgrst, 'reload schema';
commit;
