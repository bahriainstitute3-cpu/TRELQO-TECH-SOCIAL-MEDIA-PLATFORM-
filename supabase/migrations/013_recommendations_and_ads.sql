begin;

-- Recommendation signals contain only public content interactions. Private DMs
-- and message text are deliberately excluded.
create table if not exists public.recommendation_events (
  id uuid primary key default gen_random_uuid(),
  event_key uuid not null,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  event_type text not null check (event_type in ('watch', 'complete', 'rewatch', 'skip', 'search', 'profile_visit', 'hashtag_view')),
  watch_ms integer not null default 0 check (watch_ms between 0 and 86400000),
  completion_pct numeric(5,2) not null default 0 check (completion_pct between 0 and 100),
  event_context text check (event_context is null or char_length(event_context) <= 80),
  created_at timestamptz not null default now(),
  unique (user_id, event_key)
);
create index if not exists recommendation_events_user_time_idx on public.recommendation_events(user_id, created_at desc);
create index if not exists recommendation_events_post_time_idx on public.recommendation_events(post_id, created_at desc);
alter table public.recommendation_events enable row level security;
drop policy if exists "Read own recommendation events" on public.recommendation_events;
create policy "Read own recommendation events" on public.recommendation_events for select to authenticated using (user_id = auth.uid());
revoke all on public.recommendation_events from anon, authenticated;
grant select on public.recommendation_events to authenticated;

create table if not exists public.user_interests (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  interest text not null check (char_length(interest) between 1 and 64),
  score numeric(8,3) not null default 0,
  updated_at timestamptz not null default now(),
  primary key(user_id, interest)
);
create index if not exists user_interests_score_idx on public.user_interests(user_id, score desc);
alter table public.user_interests enable row level security;
drop policy if exists "Read own interests" on public.user_interests;
create policy "Read own interests" on public.user_interests for select to authenticated using (user_id = auth.uid());
revoke all on public.user_interests from anon, authenticated;
grant select on public.user_interests to authenticated;

create table if not exists public.recommendation_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  creator_id uuid references public.profiles(id) on delete cascade,
  hashtag text,
  feedback_type text not null check (feedback_type in ('not_interested', 'less_like_this', 'more_like_this', 'hide_creator', 'mute_hashtag')),
  created_at timestamptz not null default now(),
  check (
    (feedback_type in ('not_interested', 'less_like_this', 'more_like_this') and post_id is not null and creator_id is null and hashtag is null)
    or (feedback_type = 'hide_creator' and creator_id is not null and post_id is null and hashtag is null)
    or (feedback_type = 'mute_hashtag' and hashtag is not null and post_id is null and creator_id is null)
  )
);
create unique index if not exists recommendation_feedback_post_unique on public.recommendation_feedback(user_id, post_id, feedback_type) where post_id is not null;
create unique index if not exists recommendation_feedback_creator_unique on public.recommendation_feedback(user_id, creator_id, feedback_type) where creator_id is not null;
create unique index if not exists recommendation_feedback_tag_unique on public.recommendation_feedback(user_id, lower(hashtag), feedback_type) where hashtag is not null;
create index if not exists recommendation_feedback_user_type_idx on public.recommendation_feedback(user_id, feedback_type);
alter table public.recommendation_feedback enable row level security;
drop policy if exists "Read own recommendation feedback" on public.recommendation_feedback;
create policy "Read own recommendation feedback" on public.recommendation_feedback for select to authenticated using (user_id = auth.uid());
revoke all on public.recommendation_feedback from anon, authenticated;
grant select on public.recommendation_feedback to authenticated;

create or replace function public.record_recommendation_event(
  p_event_key uuid,
  p_event_type text,
  p_post_id uuid default null,
  p_watch_ms integer default 0,
  p_completion_pct numeric default 0,
  p_event_context text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare inserted_count integer;
begin
  if auth.uid() is null or p_event_key is null then raise exception 'Authentication and event key are required'; end if;
  if p_event_type not in ('watch', 'complete', 'rewatch', 'skip', 'search', 'profile_visit', 'hashtag_view') then raise exception 'Invalid recommendation event'; end if;
  if p_event_type in ('watch', 'complete', 'rewatch', 'skip') and (p_post_id is null or not public.can_view_post(p_post_id)) then
    raise exception 'This content is not available';
  end if;
  if p_event_type in ('search', 'profile_visit', 'hashtag_view') and p_post_id is not null and not public.can_view_post(p_post_id) then
    raise exception 'This content is not available';
  end if;
  insert into public.recommendation_events(event_key, user_id, post_id, event_type, watch_ms, completion_pct, event_context)
  values (p_event_key, auth.uid(), p_post_id, p_event_type, greatest(0, least(coalesce(p_watch_ms, 0), 86400000)), greatest(0, least(coalesce(p_completion_pct, 0), 100)), nullif(left(trim(coalesce(p_event_context, '')), 80), ''))
  on conflict (user_id, event_key) do nothing;
  get diagnostics inserted_count = row_count;
  if inserted_count > 0 and p_event_context is not null and p_event_context ~ '^#[a-zA-Z0-9_]{1,64}$' and p_event_type in ('watch', 'complete', 'rewatch', 'skip', 'hashtag_view') then
    insert into public.user_interests(user_id, interest, score, updated_at)
    values (auth.uid(), lower(substr(p_event_context, 2)), case p_event_type when 'skip' then -0.2 when 'complete' then 1.0 when 'rewatch' then 0.8 when 'hashtag_view' then 0.5 else greatest(0.1, least(coalesce(p_completion_pct, 0) / 100, 1)) end, now())
    on conflict(user_id, interest) do update set score = greatest(-20, least(100, public.user_interests.score + excluded.score)), updated_at = now();
  end if;
end;
$$;
revoke all on function public.record_recommendation_event(uuid, text, uuid, integer, numeric, text) from public, anon;
grant execute on function public.record_recommendation_event(uuid, text, uuid, integer, numeric, text) to authenticated;

create or replace function public.record_recommendation_feedback(p_feedback_type text, p_post_id uuid default null, p_hashtag text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  target_owner uuid;
  tag text := lower(regexp_replace(trim(coalesce(p_hashtag, '')), '^#', ''));
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if p_feedback_type in ('not_interested', 'less_like_this', 'more_like_this', 'hide_creator') then
    if p_post_id is null or not public.can_view_post(p_post_id) then raise exception 'This content is not available'; end if;
    select p.owner into target_owner from public.posts p where p.id = p_post_id;
    if p_feedback_type = 'hide_creator' then
      if target_owner = auth.uid() then raise exception 'You cannot hide yourself'; end if;
      insert into public.recommendation_feedback(user_id, creator_id, feedback_type) values (auth.uid(), target_owner, p_feedback_type)
      on conflict (user_id, creator_id, feedback_type) where creator_id is not null do nothing;
    else
      insert into public.recommendation_feedback(user_id, post_id, feedback_type) values (auth.uid(), p_post_id, p_feedback_type)
      on conflict (user_id, post_id, feedback_type) where post_id is not null do nothing;
    end if;
  elsif p_feedback_type = 'mute_hashtag' then
    if p_post_id is null or not public.can_view_post(p_post_id) or tag !~ '^[a-z0-9_]{1,64}$' then raise exception 'Choose a hashtag on an available post'; end if;
    insert into public.recommendation_feedback(user_id, hashtag, feedback_type) values (auth.uid(), tag, p_feedback_type)
    on conflict (user_id, lower(hashtag), feedback_type) where hashtag is not null do nothing;
  else
    raise exception 'Invalid recommendation feedback';
  end if;
end;
$$;
revoke all on function public.record_recommendation_feedback(text, uuid, text) from public, anon;
grant execute on function public.record_recommendation_feedback(text, uuid, text) to authenticated;

create or replace function public.reset_recommendation_preferences()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  delete from public.recommendation_feedback where user_id = auth.uid();
  delete from public.user_interests where user_id = auth.uid();
  delete from public.recommendation_events where user_id = auth.uid();
end;
$$;
revoke all on function public.reset_recommendation_preferences() from public, anon;
grant execute on function public.reset_recommendation_preferences() to authenticated;

-- Campaign review, delivery schedule and analytics are database backed.
alter table public.ad_campaigns
  add column if not exists review_status text not null default 'draft' check (review_status in ('draft', 'submitted', 'approved', 'rejected', 'suspended')),
  add column if not exists media_url text,
  add column if not exists media_type text check (media_type is null or media_type in ('image', 'video')),
  add column if not exists destination_url text,
  add column if not exists call_to_action text not null default 'Learn more',
  add column if not exists placements text[] not null default array['feed']::text[],
  add column if not exists starts_at timestamptz not null default now(),
  add column if not exists ends_at timestamptz,
  add column if not exists daily_budget numeric(12,2),
  add column if not exists spent numeric(12,2) not null default 0,
  add column if not exists cost_per_impression numeric(10,4) not null default 0.01,
  add column if not exists cost_per_click numeric(10,4) not null default 0.10,
  add column if not exists rejection_reason text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();
create index if not exists ad_campaign_delivery_idx on public.ad_campaigns(review_status, status, starts_at, ends_at);
alter table public.ad_campaigns drop constraint if exists ad_campaign_destination_url_check;
alter table public.ad_campaigns add constraint ad_campaign_destination_url_check
  check (destination_url is null or destination_url ~* '^https?://[^[:space:]]+$');
alter table public.ad_campaigns drop constraint if exists ad_campaign_daily_budget_check;
alter table public.ad_campaigns add constraint ad_campaign_daily_budget_check check (daily_budget is null or daily_budget > 0);
alter table public.ad_campaigns drop constraint if exists ad_campaign_cost_check;
alter table public.ad_campaigns add constraint ad_campaign_cost_check check (cost_per_impression > 0 and cost_per_click > 0 and spent >= 0);

create or replace function public.guard_ad_campaign_write()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if public.is_admin() then return new; end if;
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if tg_op = 'INSERT' then
    if new.owner <> auth.uid() or new.review_status not in ('draft', 'submitted') or new.spent <> 0 or new.status = 'active' then
      raise exception 'Campaign requires owner submission and administrator review';
    end if;
  else
    if old.owner <> auth.uid() then
      -- Only the granted SECURITY DEFINER impression/click RPCs can reach this
      -- spend-only path; ordinary campaign UPDATEs are still owner-scoped by RLS.
      if new.spent > old.spent and new.owner = old.owner and new.title = old.title and new.content = old.content
        and new.budget = old.budget and new.audience = old.audience and new.status = old.status
        and new.review_status = old.review_status and new.media_url is not distinct from old.media_url
        and new.media_type is not distinct from old.media_type and new.destination_url is not distinct from old.destination_url
        and new.call_to_action = old.call_to_action and new.placements = old.placements
        and new.starts_at = old.starts_at and new.ends_at is not distinct from old.ends_at
        and new.daily_budget is not distinct from old.daily_budget and new.reviewed_at is not distinct from old.reviewed_at
        and new.cost_per_impression = old.cost_per_impression and new.cost_per_click = old.cost_per_click
        and new.rejection_reason is not distinct from old.rejection_reason then
        return new;
      end if;
      raise exception 'Campaign owner permission required';
    end if;
    if new.review_status is distinct from old.review_status or new.spent is distinct from old.spent
      or new.reviewed_at is distinct from old.reviewed_at or new.rejection_reason is distinct from old.rejection_reason then
      raise exception 'Only an administrator can change campaign review or spend fields';
    end if;
    if old.review_status = 'approved' and (
      new.title is distinct from old.title or new.content is distinct from old.content
      or new.media_url is distinct from old.media_url or new.media_type is distinct from old.media_type
      or new.destination_url is distinct from old.destination_url or new.call_to_action is distinct from old.call_to_action
      or new.placements is distinct from old.placements or new.budget is distinct from old.budget
      or new.audience is distinct from old.audience or new.starts_at is distinct from old.starts_at
      or new.ends_at is distinct from old.ends_at or new.daily_budget is distinct from old.daily_budget
      or new.cost_per_impression is distinct from old.cost_per_impression or new.cost_per_click is distinct from old.cost_per_click
    ) then
      new.review_status := 'submitted';
      new.status := 'paused';
      new.reviewed_at := null;
      new.rejection_reason := null;
    end if;
    if new.status = 'active' and new.review_status <> 'approved' then raise exception 'Campaign must be approved before delivery'; end if;
  end if;
  if new.review_status = 'submitted' and (
    new.media_url is null or new.media_type is null or new.destination_url is null
    or cardinality(new.placements) < 1 or new.ends_at is null or new.ends_at <= new.starts_at
    or (new.daily_budget is not null and (new.daily_budget <= 0 or new.daily_budget > new.budget))
  ) then raise exception 'Campaign needs media, a valid destination, placement, schedule and budget'; end if;
  return new;
end;
$$;
drop trigger if exists ad_campaign_guard on public.ad_campaigns;
create trigger ad_campaign_guard before insert or update on public.ad_campaigns
for each row execute function public.guard_ad_campaign_write();

drop policy if exists "Admins read all campaigns" on public.ad_campaigns;
create policy "Admins read all campaigns" on public.ad_campaigns for select to authenticated using (public.is_admin());

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ad_campaigns') then
      begin
        alter publication supabase_realtime add table public.ad_campaigns;
      exception when insufficient_privilege then
        raise warning 'Could not add ad_campaigns to supabase_realtime; the admin campaign list will refresh on manual action.';
      end;
    end if;
  end if;
end;
$$;

create or replace function public.can_access_media(object_name text)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select
    exists (select 1 from public.profiles p where right(p.avatar_url, length(object_name) + 1) = '/' || object_name or right(p.cover_url, length(object_name) + 1) = '/' || object_name)
    or exists (select 1 from public.posts p where right(p.media_url, length(object_name) + 1) = '/' || object_name and public.can_view_post(p.id))
    or exists (select 1 from public.ad_campaigns c where right(c.media_url, length(object_name) + 1) = '/' || object_name and (c.owner = auth.uid() or public.is_admin() or (c.review_status = 'approved' and c.status = 'active' and c.starts_at <= now() and (c.ends_at is null or c.ends_at > now()))));
$$;
revoke all on function public.can_access_media(text) from public;
grant execute on function public.can_access_media(text) to anon, authenticated;

create table if not exists public.ad_reviews (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  reviewer_id uuid not null default auth.uid() references public.profiles(id),
  decision text not null check (decision in ('approved', 'rejected', 'suspended')),
  reason text not null default '',
  created_at timestamptz not null default now()
);
alter table public.ad_reviews enable row level security;
drop policy if exists "Admins read ad reviews" on public.ad_reviews;
create policy "Admins read ad reviews" on public.ad_reviews for select to authenticated using (public.is_admin());
revoke all on public.ad_reviews from anon, authenticated;
grant select on public.ad_reviews to authenticated;

create table if not exists public.ad_impressions (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  viewer_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  placement text not null check (placement in ('feed', 'reels', 'explore')),
  event_key uuid not null,
  created_at timestamptz not null default now(),
  unique(viewer_id, event_key)
);
create index if not exists ad_impressions_campaign_time_idx on public.ad_impressions(campaign_id, created_at desc);
create index if not exists ad_impressions_viewer_time_idx on public.ad_impressions(viewer_id, campaign_id, created_at desc);
alter table public.ad_impressions enable row level security;
drop policy if exists "Advertisers read campaign impressions" on public.ad_impressions;
create policy "Advertisers read campaign impressions" on public.ad_impressions for select to authenticated using (exists(select 1 from public.ad_campaigns c where c.id = campaign_id and c.owner = auth.uid()));
drop policy if exists "Admins read all ad impressions" on public.ad_impressions;
create policy "Admins read all ad impressions" on public.ad_impressions for select to authenticated using (public.is_admin());
revoke all on public.ad_impressions from anon, authenticated;
grant select on public.ad_impressions to authenticated;

create table if not exists public.ad_clicks (
  id uuid primary key default gen_random_uuid(),
  impression_id uuid not null unique references public.ad_impressions(id) on delete cascade,
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  viewer_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists ad_clicks_campaign_time_idx on public.ad_clicks(campaign_id, created_at desc);
alter table public.ad_clicks enable row level security;
drop policy if exists "Advertisers read campaign clicks" on public.ad_clicks;
create policy "Advertisers read campaign clicks" on public.ad_clicks for select to authenticated using (exists(select 1 from public.ad_campaigns c where c.id = campaign_id and c.owner = auth.uid()));
drop policy if exists "Admins read all ad clicks" on public.ad_clicks;
create policy "Admins read all ad clicks" on public.ad_clicks for select to authenticated using (public.is_admin());
revoke all on public.ad_clicks from anon, authenticated;
grant select on public.ad_clicks to authenticated;

create or replace function public.review_ad_campaign(p_campaign_id uuid, p_decision text, p_reason text default '')
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  if p_decision not in ('approved', 'rejected', 'suspended') then raise exception 'Invalid review decision'; end if;
  update public.ad_campaigns set review_status = p_decision,
    status = case when p_decision = 'approved' then 'active' else 'paused' end,
    rejection_reason = case when p_decision = 'approved' then null else left(trim(coalesce(p_reason, '')), 1000) end,
    reviewed_at = now(), updated_at = now()
  where id = p_campaign_id;
  if not found then raise exception 'Campaign not found'; end if;
  insert into public.ad_reviews(campaign_id, reviewer_id, decision, reason)
  values (p_campaign_id, auth.uid(), p_decision, left(trim(coalesce(p_reason, '')), 1000));
end;
$$;
revoke all on function public.review_ad_campaign(uuid, text, text) from public, anon;
grant execute on function public.review_ad_campaign(uuid, text, text) to authenticated;

create or replace function public.get_deliverable_ads(p_placement text, p_limit integer default 2)
returns table(id uuid, title text, content text, media_url text, media_type text, destination_url text, call_to_action text, owner uuid)
language sql stable security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select c.id, c.title, c.content, c.media_url, c.media_type, c.destination_url, c.call_to_action, c.owner
  from public.ad_campaigns c
  where auth.uid() is not null and c.owner <> auth.uid()
    and c.review_status = 'approved' and c.status = 'active'
    and p_placement = any(c.placements)
    and c.starts_at <= now() and (c.ends_at is null or c.ends_at > now())
    and c.spent < c.budget
    and c.spent < c.budget * greatest(0.05, least(1.0, extract(epoch from (now() - c.starts_at)) / greatest(3600, extract(epoch from (coalesce(c.ends_at, c.starts_at + interval '30 days') - c.starts_at)))))
    and (c.daily_budget is null or (
      (select count(*) * c.cost_per_impression from public.ad_impressions i where i.campaign_id = c.id and i.created_at >= date_trunc('day', now()))
      + (select count(*) * c.cost_per_click from public.ad_clicks k where k.campaign_id = c.id and k.created_at >= date_trunc('day', now())) < c.daily_budget
    ))
    and (select count(*) from public.ad_impressions i where i.campaign_id = c.id and i.viewer_id = auth.uid() and i.created_at > now() - interval '24 hours') < 3
    and (c.audience = 'All Pakistan' or c.audience = 'Remote' or lower(c.audience) = lower(coalesce((select p.city from public.profiles p where p.id = auth.uid()), '')))
  order by (c.spent / c.budget), md5(c.id::text || auth.uid()::text || current_date::text)
  limit greatest(1, least(coalesce(p_limit, 2), 5));
$$;
revoke all on function public.get_deliverable_ads(text, integer) from public, anon;
grant execute on function public.get_deliverable_ads(text, integer) to authenticated;

create or replace function public.record_ad_impression(p_campaign_id uuid, p_placement text, p_event_key uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare new_id uuid;
begin
  if auth.uid() is null or p_event_key is null or p_placement not in ('feed', 'reels', 'explore') then raise exception 'Invalid impression'; end if;
  perform 1 from public.ad_campaigns c where c.id = p_campaign_id and c.owner <> auth.uid()
    and c.review_status = 'approved' and c.status = 'active' and p_placement = any(c.placements)
    and c.starts_at <= now() and (c.ends_at is null or c.ends_at > now()) and c.spent + c.cost_per_impression <= c.budget
    and c.spent + c.cost_per_impression <= c.budget * greatest(0.05, least(1.0, extract(epoch from (now() - c.starts_at)) / greatest(3600, extract(epoch from (coalesce(c.ends_at, c.starts_at + interval '30 days') - c.starts_at)))))
    and (c.daily_budget is null or (
      (select count(*) * c.cost_per_impression from public.ad_impressions i where i.campaign_id = c.id and i.created_at >= date_trunc('day', now()))
      + (select count(*) * c.cost_per_click from public.ad_clicks k where k.campaign_id = c.id and k.created_at >= date_trunc('day', now()))
      + c.cost_per_impression <= c.daily_budget
    ))
    and (select count(*) from public.ad_impressions i where i.campaign_id = c.id and i.viewer_id = auth.uid() and i.created_at > now() - interval '24 hours') < 3
  for update;
  if not found then return null; end if;
  insert into public.ad_impressions(campaign_id, viewer_id, placement, event_key)
  values (p_campaign_id, auth.uid(), p_placement, p_event_key)
  on conflict (viewer_id, event_key) do nothing returning id into new_id;
  if new_id is not null then update public.ad_campaigns set spent = spent + cost_per_impression, updated_at = now() where id = p_campaign_id; end if;
  return new_id;
end;
$$;
revoke all on function public.record_ad_impression(uuid, text, uuid) from public, anon;
grant execute on function public.record_ad_impression(uuid, text, uuid) to authenticated;

create or replace function public.record_ad_click(p_impression_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare campaign uuid;
begin
  select i.campaign_id into campaign from public.ad_impressions i where i.id = p_impression_id and i.viewer_id = auth.uid();
  if campaign is null then raise exception 'Impression not found'; end if;
  insert into public.ad_clicks(impression_id, campaign_id, viewer_id) values (p_impression_id, campaign, auth.uid()) on conflict (impression_id) do nothing;
  if found then update public.ad_campaigns set spent = least(budget, spent + cost_per_click), updated_at = now() where id = campaign; end if;
end;
$$;
revoke all on function public.record_ad_click(uuid) from public, anon;
grant execute on function public.record_ad_click(uuid) to authenticated;

create or replace function public.get_my_ad_analytics()
returns table(campaign_id uuid, title text, budget numeric, spent numeric, review_status text, status text, impressions bigint, clicks bigint, ctr numeric, remaining_budget numeric)
language sql stable security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select c.id, c.title, c.budget, c.spent, c.review_status, c.status,
    count(distinct i.id), count(distinct k.id),
    case when count(distinct i.id) = 0 then 0 else round(count(distinct k.id)::numeric * 100 / count(distinct i.id), 2) end,
    greatest(0, c.budget - c.spent)
  from public.ad_campaigns c
  left join public.ad_impressions i on i.campaign_id = c.id
  left join public.ad_clicks k on k.campaign_id = c.id
  where c.owner = auth.uid()
  group by c.id
  order by c.created_at desc;
$$;
revoke all on function public.get_my_ad_analytics() from public, anon;
grant execute on function public.get_my_ad_analytics() to authenticated;

create or replace function public.get_my_ad_daily_analytics()
returns table(campaign_id uuid, activity_date date, impressions bigint, clicks bigint)
language sql stable security definer
set search_path = public, pg_temp
set row_security = off
as $$
  with daily_events as (
    select i.campaign_id, (i.created_at at time zone 'UTC')::date as activity_date, count(*) as impressions, 0::bigint as clicks
    from public.ad_impressions i join public.ad_campaigns c on c.id = i.campaign_id
    where c.owner = auth.uid() and i.created_at >= now() - interval '14 days'
    group by i.campaign_id, (i.created_at at time zone 'UTC')::date
    union all
    select k.campaign_id, (k.created_at at time zone 'UTC')::date as activity_date, 0::bigint as impressions, count(*) as clicks
    from public.ad_clicks k join public.ad_campaigns c on c.id = k.campaign_id
    where c.owner = auth.uid() and k.created_at >= now() - interval '14 days'
    group by k.campaign_id, (k.created_at at time zone 'UTC')::date
  )
  select d.campaign_id, d.activity_date, sum(d.impressions), sum(d.clicks)
  from daily_events d group by d.campaign_id, d.activity_date order by d.activity_date desc;
$$;
revoke all on function public.get_my_ad_daily_analytics() from public, anon;
grant execute on function public.get_my_ad_daily_analytics() to authenticated;

create or replace function public.get_admin_ad_analytics()
returns table(campaign_id uuid, impressions bigint, clicks bigint, spent numeric)
language sql stable security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select c.id, count(distinct i.id), count(distinct k.id), c.spent
  from public.ad_campaigns c
  left join public.ad_impressions i on i.campaign_id = c.id
  left join public.ad_clicks k on k.campaign_id = c.id
  where public.is_admin()
  group by c.id;
$$;
revoke all on function public.get_admin_ad_analytics() from public, anon;
grant execute on function public.get_admin_ad_analytics() to authenticated;

commit;
