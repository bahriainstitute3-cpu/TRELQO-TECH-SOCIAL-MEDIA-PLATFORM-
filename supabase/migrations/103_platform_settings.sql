-- Platform Settings: every limit lives in the database and is enforced here.
-- Run after all earlier migrations. Safe to run more than once.
begin;

-- ---------------------------------------------------------------- settings
create table if not exists public.platform_settings (
  key text primary key,
  section text not null check (section in ('account','content','marketplace','security')),
  label text not null,
  unit text not null default '',
  value int not null default 0,
  enabled boolean not null default true,
  default_value int not null default 0,
  default_enabled boolean not null default true,
  min_value int not null default 0,
  max_value int not null default 1000000,
  toggle_only boolean not null default false,
  sort int not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  check (toggle_only or value between min_value and max_value)
);

-- Seed only. Existing admin values are never overwritten on re-run.
insert into public.platform_settings
  (key, section, label, unit, value, default_value, enabled, default_enabled, min_value, max_value, toggle_only, sort)
select k, s, l, u, v, v, e, e, mn, mx, t, o from (values
  ('signup_per_device_day','account','Accounts per device','per day',3,true,1,1000,false,10),
  ('signup_per_ip_day','account','Accounts per IP address','per day',10,true,1,10000,false,11),
  ('username_change_days','account','Days between username changes','days',30,true,1,365,false,12),
  ('profile_name_chars','account','Profile name length','characters',30,true,3,60,false,13),
  ('profile_bio_chars','account','Bio length','characters',300,true,0,1000,false,14),
  ('avatar_mb','account','Profile picture size','MB',5,true,1,50,false,15),
  ('cover_mb','account','Cover photo size','MB',10,true,1,50,false,16),
  ('account_reports_day','account','Reports per account','per day',10,true,1,1000,false,17),
  ('posts_day','content','Posts','per day',10,true,1,1000,false,20),
  ('post_image_mb','content','Post image size','MB',5,true,1,50,false,21),
  ('follows_hour','content','Follows','per hour',10,true,1,1000,false,22),
  ('reels_day','content','Reels','per day',5,true,1,1000,false,23),
  ('image_mb','content','Reel / story image size','MB',10,true,1,50,false,24),
  ('video_mb','content','Reel video size','MB',50,true,1,500,false,25),
  ('product_image_mb','marketplace','Product image size','MB per image',5,true,1,50,false,30),
  ('products_per_seller','marketplace','Products per seller','products',50,true,0,100000,false,31),
  ('login_max_attempts','security','Failed login attempts before lock','attempts',5,true,1,100,false,40),
  ('login_lock_minutes','security','Temporary lock duration','minutes',15,true,1,1440,false,41),
  ('password_reset_day','security','Password reset requests','per day',3,true,1,100,false,42),
  ('api_writes_per_minute','security','API write requests per user','per minute',240,true,30,10000,false,43),
  ('duplicate_text_max','security','Identical comments/messages allowed','per 10 minutes',3,true,1,100,false,44),
  ('spam_protection','security','Spam protection','',0,true,0,0,true,50),
  ('bot_protection','security','Bot protection (rate limiting)','',0,true,0,0,true,51),
  ('suspicious_detection','security','Suspicious activity detection','',0,true,0,0,true,52),
  ('fake_account_detection','security','Fake account detection','',0,true,0,0,true,53),
  ('cloudinary_verification','security','Verify Cloudinary uploads on server (deploy verify-upload first)','',0,false,0,0,true,54)
) as seed(k,s,l,u,v,e,mn,mx,t,o)
on conflict (key) do nothing;

alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from public, anon, authenticated;
grant select on public.platform_settings to anon, authenticated;
drop policy if exists platform_settings_read on public.platform_settings;
create policy platform_settings_read on public.platform_settings for select to anon, authenticated using (true);

create table if not exists public.platform_setting_audit (
  id bigint generated always as identity primary key,
  admin_id uuid references public.profiles(id) on delete set null,
  key text not null,
  old_value int, old_enabled boolean,
  new_value int, new_enabled boolean,
  created_at timestamptz not null default now()
);
alter table public.platform_setting_audit enable row level security;
revoke all on public.platform_setting_audit from public, anon, authenticated;
grant select on public.platform_setting_audit to authenticated;
drop policy if exists platform_setting_audit_admin on public.platform_setting_audit;
create policy platform_setting_audit_admin on public.platform_setting_audit for select to authenticated using (public.is_admin());

-- NULL means "this limit is switched off".
create or replace function public.setting_limit(p_key text) returns int
language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select case when enabled then value end from public.platform_settings where key = p_key;
$$;
create or replace function public.setting_on(p_key text) returns boolean
language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select coalesce((select enabled from public.platform_settings where key = p_key), false);
$$;
revoke all on function public.setting_limit(text), public.setting_on(text) from public, anon, authenticated;
grant execute on function public.setting_limit(text), public.setting_on(text) to service_role;

-- Keep Storage bucket caps in step with the largest limit each bucket serves.
create or replace function public.sync_bucket_limits() returns void
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare a int := public.setting_limit('avatar_mb'); v int := public.setting_limit('video_mb');
  i int := coalesce(public.setting_limit('image_mb'), 50); p int := coalesce(public.setting_limit('post_image_mb'), 50);
  pr int := coalesce(public.setting_limit('product_image_mb'), 50);
begin
  update storage.buckets set file_size_limit = coalesce(a, 50) * 1048576::bigint where id = 'avatars';
  update storage.buckets set file_size_limit = coalesce(v, 500) * 1048576::bigint where id = 'videos';
  update storage.buckets set file_size_limit = greatest(i, p) * 1048576::bigint where id = 'posts';
  update storage.buckets set file_size_limit = greatest(coalesce(v, 500), i, pr, 50) * 1048576::bigint where id = 'trelqo-catalog';
end $$;
revoke all on function public.sync_bucket_limits() from public, anon, authenticated;

create or replace function public.admin_save_platform_settings(p_changes jsonb) returns int
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare item record; cur public.platform_settings; nv int; ne boolean; n int := 0;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Administrator permission required' using errcode = '42501'; end if;
  for item in select * from jsonb_each(coalesce(p_changes, '{}'::jsonb)) loop
    select * into cur from public.platform_settings where key = item.key for update;
    if not found then raise exception 'Unknown setting: %', item.key; end if;
    nv := coalesce((item.value->>'value')::int, cur.value);
    ne := coalesce((item.value->>'enabled')::boolean, cur.enabled);
    if not cur.toggle_only and (nv < cur.min_value or nv > cur.max_value) then
      raise exception '% must be between % and %', cur.label, cur.min_value, cur.max_value;
    end if;
    if nv = cur.value and ne = cur.enabled then continue; end if;
    update public.platform_settings set value = nv, enabled = ne, updated_at = now(), updated_by = auth.uid() where key = item.key;
    insert into public.platform_setting_audit(admin_id, key, old_value, old_enabled, new_value, new_enabled)
      values (auth.uid(), item.key, cur.value, cur.enabled, nv, ne);
    insert into public.admin_logs(admin_id, action, target_type, target_id, details)
      values (auth.uid(), 'platform_setting_changed', 'setting', item.key,
        jsonb_build_object('old_value', cur.value, 'old_enabled', cur.enabled, 'new_value', nv, 'new_enabled', ne));
    n := n + 1;
  end loop;
  if n > 0 then perform public.sync_bucket_limits(); end if;
  return n;
end $$;

create or replace function public.admin_reset_platform_settings() returns int
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare changes jsonb;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Administrator permission required' using errcode = '42501'; end if;
  select jsonb_object_agg(key, jsonb_build_object('value', default_value, 'enabled', default_enabled)) into changes from public.platform_settings;
  return public.admin_save_platform_settings(changes);
end $$;
revoke all on function public.admin_save_platform_settings(jsonb), public.admin_reset_platform_settings() from public, anon;
grant execute on function public.admin_save_platform_settings(jsonb), public.admin_reset_platform_settings() to authenticated;

-- ---------------------------------------------------------------- rolling counters
alter table public.activity_log drop constraint if exists activity_log_kind_check;
alter table public.activity_log add constraint activity_log_kind_check
  check (kind in ('follow','media_post','post','reel','report'));

create or replace function public.use_window(p_kind text, p_target text, p_limit int, p_window interval, p_message text)
returns void language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare me uuid := auth.uid(); t uuid := md5(p_target)::uuid; since timestamptz; frees timestamptz;
begin
  if me is null or p_limit is null then return; end if;
  if coalesce(public.is_admin(), false) then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text || p_kind, 0));
  since := clock_timestamp() - p_window;
  -- repeating the same action on the same target costs nothing
  if exists (select 1 from public.activity_log where user_id = me and kind = p_kind and target_id = t and created_at > since) then return; end if;
  if (select count(*) from public.activity_log where user_id = me and kind = p_kind and created_at > since) >= p_limit then
    select min(created_at) + p_window into frees from public.activity_log where user_id = me and kind = p_kind and created_at > since;
    declare mins int := greatest(1, ceil(extract(epoch from (coalesce(frees, clock_timestamp() + p_window) - clock_timestamp())) / 60))::int;
    begin
      raise exception '% Try again in about %.', p_message,
        case when mins > 90 then ceil(mins / 60.0)::int || ' hours' else mins || ' minutes' end
        using errcode = 'P0001';
    end;
  end if;
  insert into public.activity_log (user_id, kind, target_id) values (me, p_kind, t);
end $$;
revoke all on function public.use_window(text, text, int, interval, text) from public, anon, authenticated;

-- follows per hour (replaces the hard-coded daily limit of migration 079)
create or replace function public.limit_follows() returns trigger
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare row_data jsonb := to_jsonb(new); actor text; target text; lim int := public.setting_limit('follows_hour');
begin
  actor := coalesce(row_data->>'follower', row_data->>'requester');
  target := coalesce(row_data->>'followed', row_data->>'target');
  if auth.uid()::text = actor and (tg_table_name = 'follows' or row_data->>'status' = 'pending') then
    perform public.use_window('follow', target, lim, interval '1 hour',
      format('Follow limit reached: %s accounts per hour.', lim));
  end if;
  return null;
end $$;

-- posts and reels per day (replaces the hard-coded media limit of migration 079)
drop trigger if exists posts_daily_media_limit on public.posts;
create or replace function public.limit_posts() returns trigger
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare is_reel boolean; was_reel boolean; lim int;
begin
  if auth.uid() is null or new.owner is distinct from auth.uid() then return null; end if;
  is_reel := new.media_type = 'video' and public.has_media(to_jsonb(new));
  if tg_op = 'UPDATE' then
    was_reel := old.media_type = 'video' and public.has_media(to_jsonb(old));
    if was_reel or not is_reel then return null; end if;
  end if;
  if is_reel then
    lim := public.setting_limit('reels_day');
    perform public.use_window('reel', new.id::text, lim, interval '24 hours', format('Daily reel limit reached: %s reels per day.', lim));
  else
    lim := public.setting_limit('posts_day');
    perform public.use_window('post', new.id::text, lim, interval '24 hours', format('Daily post limit reached: %s posts per day.', lim));
  end if;
  return null;
end $$;
drop trigger if exists posts_platform_limit on public.posts;
create trigger posts_platform_limit after insert or update of media_url, media_urls, media_type on public.posts
  for each row execute function public.limit_posts();

create or replace function public.limit_reports() returns trigger
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare lim int := public.setting_limit('account_reports_day');
begin
  if auth.uid() is null or new.reporter_id is distinct from auth.uid() then return null; end if;
  perform public.use_window('report', new.id::text, lim, interval '24 hours', format('Daily report limit reached: %s reports per day.', lim));
  return null;
end $$;
drop trigger if exists reports_platform_limit on public.reports;
create trigger reports_platform_limit after insert on public.reports for each row execute function public.limit_reports();
drop trigger if exists message_reports_platform_limit on public.message_reports;
create trigger message_reports_platform_limit after insert on public.message_reports for each row execute function public.limit_reports();

create or replace function public.limit_products() returns trigger
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare lim int := public.setting_limit('products_per_seller');
begin
  if lim is null or auth.uid() is null or coalesce(public.is_admin(), false) then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.owner::text || 'products', 0));
  if (select count(*) from public.products where owner = new.owner) >= lim then
    raise exception 'Product limit reached: each seller can publish up to % products.', lim using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists products_platform_limit on public.products;
create trigger products_platform_limit before insert on public.products for each row execute function public.limit_products();

-- ---------------------------------------------------------------- profile text + username
create table if not exists public.username_changes (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  counted boolean not null default true,
  changed_at timestamptz not null default now()
);
create index if not exists username_changes_user_idx on public.username_changes(user_id, changed_at desc);
alter table public.username_changes enable row level security;
revoke all on public.username_changes from public, anon, authenticated;

create or replace function public.limit_profile_fields() returns trigger
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare name_max int := public.setting_limit('profile_name_chars'); bio_max int := public.setting_limit('profile_bio_chars');
  days int := public.setting_limit('username_change_days'); last_change timestamptz; setup boolean;
begin
  if tg_op = 'INSERT' then
    -- never break sign-up: trim what the provider sent
    if name_max is not null then new.name := left(new.name, name_max); end if;
    if bio_max is not null then new.bio := left(new.bio, bio_max); end if;
    return new;
  end if;
  if auth.uid() is distinct from new.id or coalesce(public.is_admin(), false) then return new; end if;
  -- values saved before a limit was lowered stay valid until edited
  if name_max is not null and new.name is distinct from old.name and char_length(new.name) > name_max then
    raise exception 'Profile name limit reached: use % characters or fewer.', name_max using errcode = 'P0001';
  end if;
  if bio_max is not null and new.bio is distinct from old.bio and char_length(new.bio) > bio_max then
    raise exception 'Bio limit reached: use % characters or fewer.', bio_max using errcode = 'P0001';
  end if;
  if lower(new.username) is distinct from lower(old.username) then
    -- choosing a username during the first 10 minutes of a new account is setup, not a change
    setup := old.created_at > now() - interval '10 minutes'
      and not exists (select 1 from public.username_changes where user_id = new.id);
    select max(changed_at) into last_change from public.username_changes where user_id = new.id and counted;
    if not setup and days is not null and last_change > now() - make_interval(days => days) then
      raise exception 'Username change limit reached: you can change it again on %.',
        to_char(last_change + make_interval(days => days), 'DD Mon YYYY') using errcode = 'P0001';
    end if;
    insert into public.username_changes(user_id, counted) values (new.id, not setup);
  end if;
  return new;
end $$;
drop trigger if exists profiles_platform_limits on public.profiles;
create trigger profiles_platform_limits before insert or update of name, bio, username on public.profiles
  for each row execute function public.limit_profile_fields();

-- ---------------------------------------------------------------- upload size, checked on the server
create or replace function public.enforce_upload_size() returns trigger
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare bytes bigint; mime text; k text; lim int;
begin
  bytes := nullif(new.metadata->>'size', '')::bigint;
  if bytes is null then return new; end if;
  mime := coalesce(new.metadata->>'mimetype', '');
  k := case
    when new.bucket_id = 'avatars' then 'avatar_mb'
    when new.bucket_id = 'videos' then 'video_mb'
    when new.bucket_id = 'posts' then case when new.name like '%/image/%' then 'post_image_mb' else 'image_mb' end
    when new.bucket_id = 'trelqo-media' then case
      when new.name like '%/profile/cover-%' then 'cover_mb'
      when mime like 'video/%' then 'video_mb'
      when mime like 'image/%' then 'image_mb' end
    when new.bucket_id = 'trelqo-catalog' then case
      when mime like 'video/%' then 'video_mb'
      when mime like 'image/%' and new.name like 'products/%' then 'product_image_mb'
      when mime like 'image/%' then 'image_mb' end
  end;
  if k is null then return new; end if;
  lim := public.setting_limit(k);
  if lim is not null and bytes > lim * 1048576::bigint then
    raise exception 'File size limit reached: this file must be % MB or smaller.', lim using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists trelqo_upload_size on storage.objects;
create trigger trelqo_upload_size before insert or update of metadata on storage.objects
  for each row execute function public.enforce_upload_size();

-- Cloudinary uploads are recorded only by the verify-upload Edge Function.
create table if not exists public.verified_uploads (
  public_id text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  bytes bigint not null,
  created_at timestamptz not null default now()
);
alter table public.verified_uploads enable row level security;
revoke all on public.verified_uploads from public, anon, authenticated;
grant all on public.verified_uploads to service_role;

create or replace function public.require_verified_cloud_media() returns trigger
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare link text; old_links text[] := '{}';
begin
  if auth.uid() is null or not public.setting_on('cloudinary_verification') then return new; end if;
  if tg_op = 'UPDATE' then old_links := array_append(coalesce(old.media_urls, '{}'), old.media_url); end if;
  foreach link in array array_append(coalesce(new.media_urls, '{}'), new.media_url) loop
    if link is null or link not like 'https://res.cloudinary.com/%' or link = any(old_links) then continue; end if;
    if not exists (select 1 from public.verified_uploads v
        where v.user_id = new.owner and position(v.public_id in link) > 0) then
      raise exception 'Upload limit check failed: this file was not verified by the server.' using errcode = 'P0001';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists posts_verified_media on public.posts;
create trigger posts_verified_media before insert or update of media_url, media_urls on public.posts
  for each row execute function public.require_verified_cloud_media();

-- ---------------------------------------------------------------- security events, spam, rate limit
create table if not exists public.security_events (
  id bigint generated always as identity primary key,
  kind text not null,
  user_id uuid references public.profiles(id) on delete set null,
  identifier text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists security_events_kind_idx on public.security_events(kind, identifier, created_at desc);
alter table public.security_events enable row level security;
revoke all on public.security_events from public, anon, authenticated;
grant all on public.security_events to service_role;

create or replace function public.block_repeated_text() returns trigger
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare lim int := public.setting_limit('duplicate_text_max'); me uuid := auth.uid(); n int;
begin
  if me is null or lim is null or not public.setting_on('spam_protection') or coalesce(public.is_admin(), false) then return new; end if;
  -- attachments and shared posts carry generic text; only compare what people type
  if char_length(btrim(new.content)) < 8 then return new; end if;
  if tg_table_name = 'messages' then
    if to_jsonb(new)->>'message_type' <> 'text' then return new; end if;
    select count(*) into n from public.messages where sender = me and content = new.content and created_at > now() - interval '10 minutes';
  else
    select count(*) into n from public.post_comments where owner = me and content = new.content and created_at > now() - interval '10 minutes';
  end if;
  if n >= lim then
    raise exception 'Spam limit reached: you have already sent this text % times. Try again later.', lim using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists messages_spam_guard on public.messages;
create trigger messages_spam_guard before insert on public.messages for each row execute function public.block_repeated_text();
drop trigger if exists comments_spam_guard on public.post_comments;
create trigger comments_spam_guard before insert on public.post_comments for each row execute function public.block_repeated_text();

create table if not exists public.api_rate_counters (
  user_id uuid not null,
  window_start timestamptz not null,
  hits int not null default 1,
  primary key (user_id, window_start)
);
alter table public.api_rate_counters enable row level security;
revoke all on public.api_rate_counters from public, anon, authenticated;

-- Runs before every REST/RPC request. Read-only requests cannot write, so they are skipped.
create or replace function public.api_guard() returns void
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare me uuid := auth.uid(); lim int; n int; w timestamptz := date_trunc('minute', now());
begin
  if me is null or current_setting('transaction_read_only') = 'on' then return; end if;
  if not public.setting_on('bot_protection') then return; end if;
  lim := public.setting_limit('api_writes_per_minute');
  if lim is null then return; end if;
  insert into public.api_rate_counters(user_id, window_start) values (me, w)
    on conflict (user_id, window_start) do update set hits = api_rate_counters.hits + 1
    returning hits into n;
  if n = 1 then delete from public.api_rate_counters where user_id = me and window_start < w; end if;
  if n > lim then
    raise sqlstate 'PT429' using message = 'Request limit reached: too many requests. Wait a minute and try again.';
  end if;
end $$;
revoke all on function public.api_guard() from public;
grant execute on function public.api_guard() to anon, authenticated, service_role;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    alter role authenticator set pgrst.db_pre_request = 'public.api_guard';
  end if;
end $$;

-- ---------------------------------------------------------------- login lock + reset quota (used by secure-auth)
create or replace function public.auth_gate(p_email text, p_action text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare who text := lower(btrim(p_email)); lim int; mins int; fails int; last_fail timestamptz; used int;
begin
  perform pg_advisory_xact_lock(hashtextextended(who || p_action, 0));
  if p_action = 'login' then
    lim := public.setting_limit('login_max_attempts'); mins := coalesce(public.setting_limit('login_lock_minutes'), 15);
    if lim is null then return jsonb_build_object('allowed', true); end if;
    select count(*), max(created_at) into fails, last_fail from public.security_events e
      where e.kind = 'login_failed' and e.identifier = who and e.created_at > now() - make_interval(mins => mins)
        and e.created_at > coalesce((select max(created_at) from public.security_events s where s.kind = 'login_ok' and s.identifier = who), '-infinity');
    if fails >= lim then
      return jsonb_build_object('allowed', false, 'message',
        format('Login limit reached: account locked after %s failed attempts. Try again in %s minutes.',
          lim, greatest(1, ceil(extract(epoch from (last_fail + make_interval(mins => mins) - now())) / 60))::int));
    end if;
    return jsonb_build_object('allowed', true, 'remaining', lim - fails);
  end if;
  lim := public.setting_limit('password_reset_day');
  if lim is not null then
    select count(*) into used from public.security_events where kind = 'password_reset' and identifier = who and created_at > now() - interval '24 hours';
    if used >= lim then
      return jsonb_build_object('allowed', false, 'message', format('Password reset limit reached: %s requests per day.', lim));
    end if;
  end if;
  insert into public.security_events(kind, identifier) values ('password_reset', who);
  return jsonb_build_object('allowed', true);
end $$;
revoke all on function public.auth_gate(text, text) from public, anon, authenticated;
grant execute on function public.auth_gate(text, text) to service_role;

-- Optional Auth Hook (Dashboard > Authentication > Hooks > Password verification). Needs a Supabase plan that offers it.
create or replace function public.hook_password_verification(event jsonb) returns jsonb
language plpgsql security definer set search_path = public, auth, pg_temp set row_security = off as $$
declare who text; gate jsonb;
begin
  select lower(email) into who from auth.users where id = (event->>'user_id')::uuid;
  if who is null then return jsonb_build_object('decision', 'continue'); end if;
  gate := public.auth_gate(who, 'login');
  if not (gate->>'allowed')::boolean then
    return jsonb_build_object('decision', 'reject', 'message', gate->>'message', 'should_logout_user', false);
  end if;
  insert into public.security_events(kind, identifier, user_id)
    values (case when (event->>'valid')::boolean then 'login_ok' else 'login_failed' end, who,
      (select id from public.profiles where id = (event->>'user_id')::uuid));
  return jsonb_build_object('decision', 'continue');
end $$;

-- Auth Hook (Dashboard > Authentication > Hooks > Before user created): accounts per device and per IP.
create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare ip text := coalesce(event->'metadata'->>'ip_address', '');
  device text := left(coalesce(event->'user'->'user_metadata'->>'device_id', ''), 64);
  dl int := public.setting_limit('signup_per_device_day'); il int := public.setting_limit('signup_per_ip_day');
begin
  perform pg_advisory_xact_lock(hashtextextended('signup' || ip, 0));
  if (device <> '' and dl is not null and (select count(*) from public.security_events
        where kind = 'signup' and details->>'device' = device and created_at > now() - interval '24 hours') >= dl)
     or (ip <> '' and il is not null and (select count(*) from public.security_events
        where kind = 'signup' and identifier = ip and created_at > now() - interval '24 hours') >= il) then
    insert into public.security_events(kind, identifier, details) values ('signup_blocked', ip, jsonb_build_object('device', device));
    return jsonb_build_object('error', jsonb_build_object('http_code', 429, 'message', 'Account creation limit reached for today. Please try again tomorrow.'));
  end if;
  insert into public.security_events(kind, identifier, details) values ('signup', ip, jsonb_build_object('device', device));
  return '{}'::jsonb;
end $$;
revoke all on function public.hook_before_user_created(jsonb), public.hook_password_verification(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant usage on schema public to supabase_auth_admin;
    grant execute on function public.hook_before_user_created(jsonb), public.hook_password_verification(jsonb) to supabase_auth_admin;
  end if;
end $$;

-- ---------------------------------------------------------------- admin security report
create or replace function public.admin_security_report() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp set row_security = off as $$
declare events jsonb := '[]'; flagged jsonb := '[]';
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Administrator permission required' using errcode = '42501'; end if;
  if public.setting_on('suspicious_detection') then
    select coalesce(jsonb_agg(x), '[]') into events from (
      select kind, identifier, created_at from public.security_events
      where kind in ('signup_blocked','login_failed') order by created_at desc limit 50) x;
  end if;
  if public.setting_on('fake_account_detection') then
    select coalesce(jsonb_agg(x), '[]') into flagged from (
      select * from (
        select p.id, p.username, p.name, p.created_at,
          array_remove(array[
            case when (select count(*) from public.reports r where r.reported_user_id = p.id and r.status = 'open') >= 3 then '3+ open reports' end,
            case when p.created_at > now() - interval '7 days' and (select count(*) from public.follows f where f.follower = p.id) >= 30 then 'new account following many people' end,
            case when p.created_at > now() - interval '7 days' and coalesce(p.avatar_url,'') = '' and coalesce(p.bio,'') = ''
              and (select count(*) from public.messages m where m.sender = p.id) >= 20 then 'empty new profile sending many messages' end
          ], null) as reasons
        from public.profiles p where p.account_status = 'active') q
      where cardinality(reasons) > 0 order by created_at desc limit 50) x;
  end if;
  return jsonb_build_object('events', events, 'flagged', flagged);
end $$;
revoke all on function public.admin_security_report() from public, anon;
grant execute on function public.admin_security_report() to authenticated;

-- ---------------------------------------------------------------- what a member has left
create or replace function public.my_platform_usage() returns jsonb
language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  with used as (
    select kind, count(*) filter (where created_at > now() - interval '24 hours') as day,
      count(*) filter (where created_at > now() - interval '1 hour') as hour
    from public.activity_log where user_id = auth.uid() group by kind)
  select jsonb_build_object(
    'posts', jsonb_build_object('used', coalesce((select day from used where kind='post'),0), 'limit', public.setting_limit('posts_day'), 'period', 'today'),
    'reels', jsonb_build_object('used', coalesce((select day from used where kind='reel'),0), 'limit', public.setting_limit('reels_day'), 'period', 'today'),
    'follows', jsonb_build_object('used', coalesce((select hour from used where kind='follow'),0), 'limit', public.setting_limit('follows_hour'), 'period', 'this hour'),
    'reports', jsonb_build_object('used', coalesce((select day from used where kind='report'),0), 'limit', public.setting_limit('account_reports_day'), 'period', 'today'),
    'products', jsonb_build_object('used', (select count(*) from public.products where owner = auth.uid()), 'limit', public.setting_limit('products_per_seller'), 'period', 'total'),
    'username_next_change', (select max(changed_at) + make_interval(days => public.setting_limit('username_change_days'))
      from public.username_changes where user_id = auth.uid() and counted)
  ) where auth.uid() is not null;
$$;
revoke all on function public.my_platform_usage() from public, anon;
grant execute on function public.my_platform_usage() to authenticated;

-- ---------------------------------------------------------------- official TRELQO TECH profile (follow is opt-in)
update public.profiles p set name = 'Trelqo Tech'
from auth.users u where u.id = p.id and lower(u.email) = 'trelqotechcontact@gmail.com' and u.email_confirmed_at is not null;

create table if not exists public.official_follow_choices (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  followed boolean not null,
  chosen_at timestamptz not null default now()
);
alter table public.official_follow_choices enable row level security;
revoke all on public.official_follow_choices from public, anon, authenticated;
grant select, insert, update on public.official_follow_choices to authenticated;
drop policy if exists official_follow_own on public.official_follow_choices;
create policy official_follow_own on public.official_follow_choices for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.official_profile() returns jsonb
language sql stable security definer set search_path = public, auth, pg_temp set row_security = off as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'username', p.username, 'avatar_url', p.avatar_url,
    'contact_email', 'trelqotechcontact@gmail.com',
    'following', exists(select 1 from public.follows f where f.follower = auth.uid() and f.followed = p.id),
    'answered', exists(select 1 from public.official_follow_choices c where c.user_id = auth.uid()))
  from auth.users u join public.profiles p on p.id = u.id
  where lower(u.email) = 'trelqotechcontact@gmail.com' and u.email_confirmed_at is not null and auth.uid() is not null
  limit 1;
$$;
revoke all on function public.official_profile() from public, anon;
grant execute on function public.official_profile() to authenticated;

select public.sync_bucket_limits();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'platform_settings') then
    alter publication supabase_realtime add table public.platform_settings;
  end if;
end $$;

notify pgrst, 'reload config';
notify pgrst, 'reload schema';
commit;
