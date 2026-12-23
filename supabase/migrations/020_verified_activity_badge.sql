begin;

-- Keep historical coin balances and purchases intact, but stop issuing old rewards.
drop trigger if exists posts_qualifying_reward on public.posts;
drop trigger if exists comments_coin_reward on public.post_comments;
drop function if exists public.claim_daily_post_coin(uuid);
drop function if exists public.purchase_reward(text);
drop function if exists public.award_coin_for_comment();
drop function if exists public.track_qualifying_post();

alter table public.profiles
  add column if not exists verified_activity_status text not null default 'locked',
  add column if not exists verified_activity_unlocked_at timestamptz,
  add column if not exists verified_activity_revoked_at timestamptz,
  add column if not exists verified_activity_badge_granted boolean not null default false;
alter table public.profiles drop constraint if exists profiles_verified_activity_status_check;
alter table public.profiles add constraint profiles_verified_activity_status_check
  check (verified_activity_status in ('locked','unlocked','revoked'));
create index if not exists posts_verified_activity_owner_idx on public.posts(owner,created_at,id);
update public.profiles p set verified_activity_badge_granted=true
where p.verification_badge='white' and exists(
  select 1 from public.verification_history h where h.user_id=p.id and h.badge='white'
    and h.action='awarded' and h.reason like 'Reached 100 published posts or reels%'
);

-- Ignore client-supplied registration, count and badge fields during signup.
create or replace function public.assign_profile_registration()
returns trigger language plpgsql security definer
set search_path = public, pg_temp set row_security = off
as $$
declare n bigint;
begin
  if auth.uid() is not null and not public.is_admin() then
    new.registration_number := null;
    new.registered_at := null;
    new.verification_badge := null;
    new.verification_awarded_at := null;
    new.qualifying_content_count := 0;
    new.verified_activity_status := 'locked';
    new.verified_activity_unlocked_at := null;
    new.verified_activity_revoked_at := null;
    new.verified_activity_badge_granted := false;
  end if;
  if new.registration_number is null then
    n := nextval('public.profile_registration_seq');
    new.registration_number := n;
    new.registered_at := coalesce(new.registered_at,new.created_at,now());
    if new.id=(select value::uuid from public.platform_config where key='founder_user_id') then
      new.verification_badge := 'golden';
    elsif n=1 then new.verification_badge := 'blue';
    elsif n<=3 then new.verification_badge := 'black';
    elsif n<=10 then new.verification_badge := 'silver';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.verified_activity_fingerprint(post_content text, post_media_urls text[], post_media_url text, post_media_type text)
returns text
language sql stable security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select md5(case when media.names <> '' then lower(coalesce(post_media_type,'')) || '|media|' || media.names
    else 'text|' || lower(regexp_replace(btrim(coalesce(post_content,'')), '\s+', ' ', 'g')) end)
  from (select coalesce((
    select string_agg(source.identity,'|' order by source.identity)
    from (
      select coalesce((
        select case when nullif(coalesce(o.metadata->>'eTag',o.metadata->>'etag'),'') is null then null
          else 'etag:'||coalesce(o.metadata->>'eTag',o.metadata->>'etag')||':'||coalesce(o.metadata->>'size','') end
        from storage.objects o
        where o.bucket_id=split_part(ref.object_ref,'/',1)
          and o.name=substring(ref.object_ref from '^[^/]+/(.*)$')
        limit 1
      ), 'file:'||regexp_replace(regexp_replace(regexp_replace(btrim(ref.url),'[?#].*$',''), '^.*/',''), '^[0-9a-fA-F-]{36}-','')) identity
      from (
        select url,regexp_replace(regexp_replace(btrim(url),'[?#].*$',''), '^.*/object/(public|sign)/','') object_ref
        from unnest(coalesce(post_media_urls,'{}'::text[]) || case when nullif(btrim(post_media_url),'') is null then '{}'::text[] else array[post_media_url] end) as media_item(url)
        where nullif(btrim(url),'') is not null
      ) ref
    ) source
  ), '') names) media;
$$;
revoke all on function public.verified_activity_fingerprint(text,text[],text,text) from public, anon, authenticated;

-- Recompute from published post rows. Matching normalized text and uploaded
-- filenames from one owner count once; deleted rows no longer contribute.
create or replace function public.refresh_verified_activity(target_user uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  v_count integer;
  v_status text;
  v_badge text;
  v_granted boolean;
begin
  if target_user is null then return; end if;
  select verified_activity_status, verification_badge, verified_activity_badge_granted
    into v_status,v_badge,v_granted from public.profiles where id=target_user for update;
  if not found then return; end if;

  with fingerprints as (
    select p.id, p.owner, p.created_at,
      public.verified_activity_fingerprint(p.content,p.media_urls,p.media_url,p.media_type) fingerprint
    from public.posts p
    where p.owner=target_user
      and (nullif(btrim(coalesce(p.content,'')),'') is not null
        or nullif(btrim(coalesce(p.media_url,'')),'') is not null
        or exists(select 1 from unnest(coalesce(p.media_urls,'{}'::text[])) m where nullif(btrim(m),'') is not null))
  ), ranked as (
    select row_number() over(partition by owner,fingerprint order by created_at,id) n
    from fingerprints
  )
  select count(*) filter(where n=1)::integer into v_count from ranked;

  perform set_config('trelqo.allow_verified_activity_update','on',true);
  update public.profiles set qualifying_content_count=v_count where id=target_user;

  if v_count >= 100 and v_status='locked' then
    update public.profiles set
      verified_activity_status='unlocked',
      verified_activity_unlocked_at=coalesce(verified_activity_unlocked_at,now()),
      verified_activity_revoked_at=null,
      verified_activity_badge_granted=(verification_badge is null),
      verification_badge=case when verification_badge is null then 'white' else verification_badge end,
      verification_awarded_at=case when verification_badge is null then now() else verification_awarded_at end
    where id=target_user;
    insert into public.verification_history(user_id,badge,action,reason)
      values(target_user,'white','awarded','Reached 100 unique published posts or reels');
    insert into public.notifications(user_id,kind,title,body,target_type,target_id)
      values(target_user,'system','Verified Activity unlocked','Congratulations! You published 100 qualifying original posts or reels.','profile',target_user::text);
  elsif v_count < 100 and v_status='unlocked' then
    update public.profiles set
      verified_activity_status='locked',
      verified_activity_revoked_at=now(),
      verification_badge=case when verified_activity_badge_granted and verification_badge='white' then null else verification_badge end,
      verification_awarded_at=case when verified_activity_badge_granted and verification_badge='white' then null else verification_awarded_at end,
      verified_activity_badge_granted=false
    where id=target_user;
    insert into public.verification_history(user_id,badge,action,reason)
      values(target_user,'white','revoked','Qualifying content fell below 100 after a post was deleted or edited');
  end if;
  perform set_config('trelqo.allow_verified_activity_update','off',true);
end;
$$;
revoke all on function public.refresh_verified_activity(uuid) from public, anon, authenticated;

create or replace function public.protect_verified_activity_profile_fields()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if auth.uid() is not null
    and not public.is_admin()
    and coalesce(current_setting('trelqo.allow_verified_activity_update',true),'off') <> 'on'
    and (
      new.qualifying_content_count is distinct from old.qualifying_content_count
      or new.verification_badge is distinct from old.verification_badge
      or new.verification_awarded_at is distinct from old.verification_awarded_at
      or new.verified_activity_status is distinct from old.verified_activity_status
      or new.verified_activity_unlocked_at is distinct from old.verified_activity_unlocked_at
      or new.verified_activity_revoked_at is distinct from old.verified_activity_revoked_at
      or new.verified_activity_badge_granted is distinct from old.verified_activity_badge_granted
    ) then
    raise exception 'Verified activity fields are managed by TRELQO';
  end if;
  return new;
end;
$$;
drop trigger if exists protect_verified_activity_fields on public.profiles;
create trigger protect_verified_activity_fields before update on public.profiles
for each row execute function public.protect_verified_activity_profile_fields();

create or replace function public.track_verified_activity_post()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if tg_op='DELETE' then
    perform public.refresh_verified_activity(old.owner);
    return old;
  elsif tg_op='UPDATE' then
    if old.owner is distinct from new.owner then perform public.refresh_verified_activity(old.owner); end if;
    perform public.refresh_verified_activity(new.owner);
    return new;
  end if;
  perform public.refresh_verified_activity(new.owner);
  return new;
end;
$$;
revoke all on function public.track_verified_activity_post() from public, anon, authenticated;
drop trigger if exists posts_verified_activity on public.posts;
create trigger posts_verified_activity after insert or delete or update of owner,content,media_url,media_urls,media_type on public.posts
for each row execute function public.track_verified_activity_post();

-- Backfill the secure count while preserving every existing public badge value.
with fingerprints as (
  select p.id,p.owner,p.created_at,
    public.verified_activity_fingerprint(p.content,p.media_urls,p.media_url,p.media_type) fingerprint
  from public.posts p
  where nullif(btrim(coalesce(p.content,'')),'') is not null
    or nullif(btrim(coalesce(p.media_url,'')),'') is not null
    or exists(select 1 from unnest(coalesce(p.media_urls,'{}'::text[])) m where nullif(btrim(m),'') is not null)
), ranked as (
  select owner,row_number() over(partition by owner,fingerprint order by created_at,id) n from fingerprints
), totals as (
  select owner,count(*) filter(where n=1)::integer qualifying_count from ranked group by owner
)
update public.profiles p set
  qualifying_content_count=coalesce(t.qualifying_count,0),
  verified_activity_status=case when coalesce(t.qualifying_count,0)>=100 then 'unlocked' else 'locked' end,
  verified_activity_unlocked_at=case when coalesce(t.qualifying_count,0)>=100 then coalesce(p.verified_activity_unlocked_at,now()) else p.verified_activity_unlocked_at end,
  verified_activity_badge_granted=coalesce(p.verified_activity_badge_granted,false)
from (select pr.id,totals.qualifying_count from public.profiles pr left join totals on totals.owner=pr.id) t
where p.id=t.id;

-- Historical white badges stay untouched. Newly eligible users without an
-- existing badge receive the activity badge; higher-priority badges are kept.
with awarded as (
  update public.profiles set verification_badge='white',verification_awarded_at=now(),verified_activity_badge_granted=true
  where qualifying_content_count>=100 and verification_badge is null
  returning id
), history as (
  insert into public.verification_history(user_id,badge,action,reason)
  select id,'white','awarded','Reached 100 unique published posts or reels (migration backfill)' from awarded
  returning user_id
)
insert into public.notifications(user_id,kind,title,body,target_type,target_id)
select user_id,'system','Verified Activity unlocked','Congratulations! You have 100 qualifying original posts or reels.','profile',user_id::text
from history;

create or replace function public.get_my_verified_activity()
returns table(qualifying_count integer,badge text,activity_status text,unlocked_at timestamptz,badge_granted boolean)
language sql stable security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select p.qualifying_content_count,p.verification_badge,p.verified_activity_status,p.verified_activity_unlocked_at,p.verified_activity_badge_granted
  from public.profiles p where p.id=auth.uid() and public.is_active_user();
$$;
revoke all on function public.get_my_verified_activity() from public;
grant execute on function public.get_my_verified_activity() to authenticated;

create or replace function public.admin_list_verified_activity()
returns table(user_id uuid,username text,display_name text,avatar_url text,qualifying_count integer,verification_badge text,
  activity_status text,unlocked_at timestamptz,revoked_at timestamptz,badge_granted boolean)
language plpgsql stable security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Admin access required'; end if;
  return query select p.id,p.username,p.name,p.avatar_url,p.qualifying_content_count,p.verification_badge,
    p.verified_activity_status,p.verified_activity_unlocked_at,p.verified_activity_revoked_at,p.verified_activity_badge_granted
    from public.profiles p
    order by p.qualifying_content_count desc,p.name,p.id;
end;
$$;
revoke all on function public.admin_list_verified_activity() from public;
grant execute on function public.admin_list_verified_activity() to authenticated;

create or replace function public.admin_set_verified_activity(target_user uuid, decision text, reason text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare p public.profiles%rowtype; v_badge text;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Admin access required'; end if;
  if decision not in ('revoke','restore') or char_length(btrim(coalesce(reason,''))) not between 3 and 1000 then
    raise exception 'Choose revoke or restore and provide a reason';
  end if;
  select * into p from public.profiles where id=target_user for update;
  if not found then raise exception 'User not found'; end if;
  if decision='restore' and p.qualifying_content_count<100 then raise exception 'User must have 100 qualifying posts to restore the activity badge'; end if;
  if decision='revoke' and p.verified_activity_status<>'unlocked' then raise exception 'Activity badge is not currently unlocked'; end if;
  if decision='restore' and p.verified_activity_status<>'revoked' then raise exception 'Activity badge is not revoked'; end if;

  v_badge:=p.verification_badge;
  perform set_config('trelqo.allow_verified_activity_update','on',true);
  if decision='revoke' then
    update public.profiles set
      verified_activity_status='revoked',verified_activity_revoked_at=now(),
      verification_badge=case when verified_activity_badge_granted and verification_badge='white' then null else verification_badge end,
      verification_awarded_at=case when verified_activity_badge_granted and verification_badge='white' then null else verification_awarded_at end,
      verified_activity_badge_granted=false
    where id=target_user;
    v_badge:=case when p.verified_activity_badge_granted and p.verification_badge='white' then null else p.verification_badge end;
  else
    update public.profiles set
      verified_activity_status='unlocked',verified_activity_unlocked_at=coalesce(verified_activity_unlocked_at,now()),verified_activity_revoked_at=null,
      verified_activity_badge_granted=(verification_badge is null),
      verification_badge=case when verification_badge is null then 'white' else verification_badge end,
      verification_awarded_at=case when verification_badge is null then now() else verification_awarded_at end
    where id=target_user;
    v_badge:=case when p.verification_badge is null then 'white' else p.verification_badge end;
  end if;
  perform set_config('trelqo.allow_verified_activity_update','off',true);
  insert into public.verification_history(user_id,badge,action,actor_id,reason)
    values(target_user,'white',case when decision='revoke' then 'revoked' else 'restored' end,auth.uid(),btrim(reason));
  insert into public.admin_logs(admin_id,action,target_type,target_id,details)
    values(auth.uid(),'verified_activity_'||decision,'profile',target_user::text,jsonb_build_object('reason',btrim(reason),'qualifying_count',p.qualifying_content_count));
  return jsonb_build_object('user_id',target_user,'activity_status',case when decision='revoke' then 'revoked' else 'unlocked' end,'verification_badge',v_badge);
end;
$$;
revoke all on function public.admin_set_verified_activity(uuid,text,text) from public;
grant execute on function public.admin_set_verified_activity(uuid,text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
