-- Apply after schema.sql and recommend.sql in the Supabase SQL Editor.
create extension if not exists pgcrypto;

alter table public.profiles add column if not exists username text;
update public.profiles
set username = coalesce(nullif(regexp_replace(lower(left(name, 18)), '[^a-z0-9_]+', '', 'g'), ''), 'user')
  || '_' || substr(id::text, 1, 8)
where username is null or btrim(username) = '';
alter table public.profiles alter column username set not null;
create unique index if not exists profiles_username_lower_unique on public.profiles (lower(username));

create or replace function public.is_uuid(value text)
returns boolean
language sql
immutable
as $$
  select value is not null
    and value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
$$;

create or replace function public.new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  display_name text;
  username_base text;
  requested_username text;
  fallback_username text;
  profile_username text;
  oauth_avatar text;
begin
  display_name := coalesce(
    nullif(left(btrim(coalesce(
      new.raw_user_meta_data->>'name',
      new.raw_user_meta_data->>'full_name',
      new.raw_user_meta_data->>'preferred_username',
      split_part(coalesce(new.email, ''), '@', 1)
    )), 60), ''),
    'New user'
  );
  username_base := coalesce(
    nullif(left(regexp_replace(lower(coalesce(
      new.raw_user_meta_data->>'preferred_username',
      new.raw_user_meta_data->>'name',
      new.raw_user_meta_data->>'full_name',
      split_part(coalesce(new.email, ''), '@', 1),
      'user'
    )), '[^a-z0-9_]+', '', 'g'), 20), ''),
    'user'
  );
  fallback_username := username_base || '_' || substr(new.id::text, 1, 8);
  requested_username := lower(btrim(coalesce(new.raw_user_meta_data->>'username', '')));
  oauth_avatar := coalesce(
    nullif(new.raw_user_meta_data->>'avatar_url', ''),
    nullif(new.raw_user_meta_data->>'picture', '')
  );
  if oauth_avatar is not null and oauth_avatar !~* '^https?://' then
    oauth_avatar := null;
  end if;

  if requested_username ~ '^[a-z0-9_]{3,30}$'
     and not exists (select 1 from public.profiles p where lower(p.username) = requested_username) then
    profile_username := requested_username;
  else
    profile_username := fallback_username;
  end if;

  begin
    insert into public.profiles (id, name, username, bio, avatar_url)
    values (
      new.id,
      display_name,
      profile_username,
      left(coalesce(new.raw_user_meta_data->>'bio', ''), 1000),
      oauth_avatar
    )
    on conflict (id) do nothing;
  exception when unique_violation then
    insert into public.profiles (id, name, username, bio, avatar_url)
    values (
      new.id,
      display_name,
      fallback_username,
      left(coalesce(new.raw_user_meta_data->>'bio', ''), 1000),
      oauth_avatar
    )
    on conflict (id) do nothing;
  end;
  return new;
end;
$$;

alter table public.profiles
  add column if not exists is_private boolean not null default false,
  add column if not exists headline text not null default '',
  add column if not exists bio text not null default '',
  add column if not exists skills text not null default '',
  add column if not exists location text not null default '',
  add column if not exists avatar_url text,
  add column if not exists cover_url text,
  add column if not exists website text not null default '',
  add column if not exists instagram_url text not null default '',
  add column if not exists linkedin_url text not null default '',
  add column if not exists youtube_url text not null default '',
  add column if not exists links text[] not null default '{}',
  add column if not exists updated_at timestamptz not null default now();

alter table public.profiles
  drop constraint if exists profiles_username_format_check,
  add constraint profiles_username_format_check
    check (username ~ '^[a-z0-9_]{3,30}$') not valid;
alter table public.profiles
  drop constraint if exists profiles_avatar_url_scheme_check,
  add constraint profiles_avatar_url_scheme_check
    check (avatar_url is null or avatar_url ~* '^https?://') not valid;
alter table public.profiles
  drop constraint if exists profiles_cover_url_scheme_check,
  add constraint profiles_cover_url_scheme_check
    check (cover_url is null or cover_url ~* '^https?://') not valid;

insert into public.profiles (id, name, username, bio, avatar_url)
select
  u.id,
  coalesce(
    nullif(left(btrim(coalesce(u.raw_user_meta_data->>'name', u.raw_user_meta_data->>'full_name', split_part(coalesce(u.email, ''), '@', 1))), 60), ''),
    'New user'
  ),
  coalesce(
    nullif(left(regexp_replace(lower(coalesce(u.raw_user_meta_data->>'preferred_username', u.raw_user_meta_data->>'name', u.raw_user_meta_data->>'full_name', split_part(coalesce(u.email, ''), '@', 1), 'user')), '[^a-z0-9_]+', '', 'g'), 20), ''),
    'user'
  ) || '_' || substr(u.id::text, 1, 8),
  left(coalesce(u.raw_user_meta_data->>'bio', ''), 1000),
  case
    when coalesce(nullif(u.raw_user_meta_data->>'avatar_url', ''), nullif(u.raw_user_meta_data->>'picture', '')) ~* '^https?://'
      then coalesce(nullif(u.raw_user_meta_data->>'avatar_url', ''), nullif(u.raw_user_meta_data->>'picture', ''))
    else null
  end
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;

update public.profiles p
set avatar_url = coalesce(nullif(u.raw_user_meta_data->>'avatar_url', ''), nullif(u.raw_user_meta_data->>'picture', ''))
from auth.users u
where p.id = u.id
  and p.avatar_url is null
  and coalesce(nullif(u.raw_user_meta_data->>'avatar_url', ''), nullif(u.raw_user_meta_data->>'picture', '')) ~* '^https?://';

alter table public.services
  add column if not exists category text not null default 'Other';

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 3000),
  media_url text,
  media_type text not null default 'image' check (media_type in ('image', 'video')),
  created_at timestamptz not null default now()
);

alter table public.posts
  add column if not exists view_count integer not null default 0 check (view_count >= 0);

create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 1000),
  created_at timestamptz not null default now()
);

create table if not exists public.post_reposts (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.post_views (
  post_id uuid not null references public.posts(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (post_id, viewer_id)
);

create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('product', 'service', 'job', 'business', 'event', 'community')),
  title text not null check (char_length(title) between 3 and 100),
  description text not null check (char_length(description) between 1 and 3000),
  category text not null default 'Other',
  city text not null default 'Remote',
  price numeric(12, 2) not null default 0 check (price >= 0),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.saved_items (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (num_nonnulls(post_id, listing_id) = 1)
);

create unique index if not exists saved_items_post_unique
  on public.saved_items(user_id, post_id) where post_id is not null;
create unique index if not exists saved_items_listing_unique
  on public.saved_items(user_id, listing_id) where listing_id is not null;

create table if not exists public.follows (
  follower uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  followed uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower, followed),
  check (follower <> followed)
);

create table if not exists public.listing_actions (
  listing_id uuid not null references public.listings(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  action text not null check (action in ('apply', 'attend', 'join')),
  created_at timestamptz not null default now(),
  primary key (listing_id, user_id, action)
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references public.profiles(id) on delete cascade,
  user_b uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete set null,
  is_group boolean not null default false,
  title text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (user_a < user_b)
);

alter table public.conversations
  add column if not exists is_group boolean not null default false,
  add column if not exists title text not null default '',
  add column if not exists created_by uuid references public.profiles(id) on delete set null;

drop index if exists public.conversations_pair_listing_unique;
create unique index conversations_pair_listing_unique
  on public.conversations (user_a, user_b, (coalesce(listing_id, '00000000-0000-0000-0000-000000000000'::uuid)))
  where is_group = false;

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  status text not null default 'accepted' check (status in ('pending', 'accepted', 'declined')),
  inbox_category text not null default 'primary' check (inbox_category in ('primary', 'general')),
  last_read_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

insert into public.conversation_members (conversation_id, user_id, role, status)
select c.id, member.user_id, 'member', 'accepted'
from public.conversations c
cross join lateral (values (c.user_a), (c.user_b)) as member(user_id)
on conflict (conversation_id, user_id) do nothing;

create index if not exists conversation_members_user_idx
  on public.conversation_members (user_id, status, conversation_id);

alter table public.profiles
  add column if not exists message_privacy text not null default 'everyone'
  check (message_privacy in ('everyone', 'followers', 'following', 'nobody'));

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 4000),
  message_type text not null default 'text' check (message_type in ('text', 'image', 'video', 'voice', 'post', 'reel', 'link')),
  attachment_path text,
  attachment_mime text,
  duration_seconds numeric(8, 2) check (duration_seconds is null or duration_seconds >= 0),
  reply_to uuid references public.messages(id) on delete set null,
  shared_post_id uuid references public.posts(id) on delete set null,
  forwarded_from uuid references public.messages(id) on delete set null,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.messages
  add column if not exists message_type text not null default 'text'
    check (message_type in ('text', 'image', 'video', 'voice', 'post', 'reel', 'link')),
  add column if not exists attachment_path text,
  add column if not exists attachment_mime text,
  add column if not exists duration_seconds numeric(8, 2),
  add column if not exists reply_to uuid references public.messages(id) on delete set null,
  add column if not exists shared_post_id uuid references public.posts(id) on delete set null,
  add column if not exists forwarded_from uuid references public.messages(id) on delete set null,
  add column if not exists edited_at timestamptz;

alter table public.messages drop constraint if exists messages_attachment_shape_check;
alter table public.messages add constraint messages_attachment_shape_check check (
  message_type in ('text', 'link')
  or (message_type in ('image', 'video', 'voice') and attachment_path is not null)
  or (message_type in ('post', 'reel') and shared_post_id is not null)
) not valid;
alter table public.messages validate constraint messages_attachment_shape_check;

create table if not exists public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  reaction text not null check (reaction in ('❤️', '😂', '👍', '😮', '😢', '🙏')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table if not exists public.message_receipts (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  delivered_at timestamptz,
  read_at timestamptz,
  primary key (message_id, user_id)
);

update public.conversation_members cm
set last_read_at = (
  select max(m.created_at) from public.messages m where m.conversation_id = cm.conversation_id
)
where cm.last_read_at is null
  and exists (select 1 from public.messages m where m.conversation_id = cm.conversation_id);

insert into public.message_receipts (message_id, user_id, delivered_at, read_at)
select m.id, cm.user_id, m.created_at,
  case when cm.last_read_at >= m.created_at then m.created_at else null end
from public.messages m
join public.conversation_members cm on cm.conversation_id = m.conversation_id and cm.user_id <> m.sender
join public.conversations c on c.id = m.conversation_id
where cm.status = 'accepted' or (cm.status = 'pending' and not c.is_group)
on conflict (message_id, user_id) do nothing;

create table if not exists public.blocked_users (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  blocked_user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_user_id),
  check (user_id <> blocked_user_id)
);

create table if not exists public.message_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  reported_user_id uuid not null references public.profiles(id) on delete cascade,
  message_id uuid references public.messages(id) on delete set null,
  reason text not null check (char_length(reason) between 3 and 500),
  created_at timestamptz not null default now()
);

create or replace function public.is_conversation_member(target_conversation uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = target_conversation
      and cm.user_id = auth.uid()
      and cm.status in ('accepted', 'pending')
      and not exists (
        select 1
        from public.conversation_members other_member
        join public.blocked_users b
          on (b.user_id = auth.uid() and b.blocked_user_id = other_member.user_id)
          or (b.user_id = other_member.user_id and b.blocked_user_id = auth.uid())
        where other_member.conversation_id = cm.conversation_id
          and other_member.user_id <> auth.uid()
          and other_member.status in ('accepted', 'pending')
      )
  );
$$;

revoke all on function public.is_conversation_member(uuid) from public;
grant execute on function public.is_conversation_member(uuid) to authenticated;

create or replace function public.can_read_conversation_messages(target_conversation uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1
    from public.conversation_members cm
    join public.conversations c on c.id = cm.conversation_id
    where cm.conversation_id = target_conversation and cm.user_id = auth.uid()
      and (cm.status = 'accepted' or (cm.status = 'pending' and not c.is_group))
      and public.is_conversation_member(target_conversation)
  );
$$;

revoke all on function public.can_read_conversation_messages(uuid) from public;
grant execute on function public.can_read_conversation_messages(uuid) to authenticated;

create or replace function public.start_conversation(other_user uuid, about_listing uuid default null)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  v_conversation_id uuid;
  listing_owner uuid;
  target_privacy text;
  trusted boolean := false;
begin
  if current_user_id is null or other_user is null or other_user = current_user_id then
    raise exception 'A valid other user is required';
  end if;
  if exists (
    select 1 from public.blocked_users b
    where (b.user_id = current_user_id and b.blocked_user_id = other_user)
       or (b.user_id = other_user and b.blocked_user_id = current_user_id)
  ) then
    raise exception 'Messaging is unavailable for this account';
  end if;
  if about_listing is not null then
    select owner into listing_owner from public.listings where id = about_listing;
    if listing_owner is distinct from other_user then
      raise exception 'The listing does not belong to that user';
    end if;
  end if;

  select message_privacy into target_privacy from public.profiles where id = other_user;
  select exists (
    select 1 from public.conversations c
    join public.conversation_members recipient on recipient.conversation_id = c.id
    join public.conversation_members sender on sender.conversation_id = c.id
    where c.is_group = false
      and c.user_a = least(current_user_id, other_user)
      and c.user_b = greatest(current_user_id, other_user)
      and c.listing_id is not distinct from about_listing
      and recipient.user_id = other_user and recipient.status = 'accepted'
      and sender.user_id = current_user_id and sender.status = 'accepted'
  ) into trusted;

  if not trusted then
    if target_privacy = 'followers' then
      select exists (
        select 1 from public.follows f
        where f.follower = current_user_id and f.followed = other_user
      ) into trusted;
    elsif target_privacy = 'following' then
      select exists (
        select 1 from public.follows f
        where f.follower = other_user and f.followed = current_user_id
      ) into trusted;
    end if;
  end if;
  if not trusted and target_privacy = 'followers' then
    raise exception 'Only this user’s followers can message them';
  elsif not trusted and target_privacy = 'following' then
    raise exception 'This user only accepts messages from accounts they follow';
  elsif not trusted and (target_privacy is null or target_privacy = 'nobody') then
    raise exception 'This user is not accepting new messages';
  end if;

  insert into public.conversations (user_a, user_b, listing_id, created_by)
  values (least(current_user_id, other_user), greatest(current_user_id, other_user), about_listing, current_user_id)
  on conflict do nothing;

  select id into v_conversation_id
  from public.conversations
  where is_group = false
    and user_a = least(current_user_id, other_user)
    and user_b = greatest(current_user_id, other_user)
    and listing_id is not distinct from about_listing;

  insert into public.conversation_members (conversation_id, user_id, role, status)
  values
    (v_conversation_id, current_user_id, 'member', 'accepted'),
    (v_conversation_id, other_user, 'member', case when trusted then 'accepted' else 'pending' end)
  on conflict (conversation_id, user_id) do nothing;

  if exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = v_conversation_id
      and cm.user_id = other_user
      and cm.status = 'declined'
  ) then
    raise exception 'This user declined your previous message request';
  end if;
  return v_conversation_id;
end;
$$;

create or replace function public.create_group_conversation(member_ids uuid[], group_title text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  first_member uuid;
  created_conversation uuid;
  target_member uuid;
begin
  if current_user_id is null then raise exception 'Authentication is required'; end if;
  if member_ids is null or cardinality(member_ids) < 1 then
    raise exception 'Choose at least one other member';
  end if;
  if char_length(btrim(coalesce(group_title, ''))) not between 1 and 80 then
    raise exception 'Group name must contain 1 to 80 characters';
  end if;
  select member_id into first_member
  from unnest(member_ids) as members(member_id)
  where member_id <> current_user_id
  limit 1;
  if first_member is null then raise exception 'Choose another user'; end if;

  insert into public.conversations (user_a, user_b, is_group, title, created_by)
  values (least(current_user_id, first_member), greatest(current_user_id, first_member), true, btrim(group_title), current_user_id)
  returning id into created_conversation;

  insert into public.conversation_members (conversation_id, user_id, role, status)
  values (created_conversation, current_user_id, 'admin', 'accepted');
  foreach target_member in array member_ids loop
    if target_member <> current_user_id then
      if not exists (select 1 from public.profiles p where p.id = target_member) then
        raise exception 'One of the selected accounts does not exist';
      end if;
      if exists (
        select 1 from public.blocked_users b
        where (b.user_id = current_user_id and b.blocked_user_id = target_member)
           or (b.user_id = target_member and b.blocked_user_id = current_user_id)
      ) then
        raise exception 'A selected account cannot be added to this group';
      end if;
      if exists (
        select 1 from public.conversation_members cm
        join public.blocked_users b
          on (b.user_id = cm.user_id and b.blocked_user_id = target_member)
          or (b.user_id = target_member and b.blocked_user_id = cm.user_id)
        where cm.conversation_id = created_conversation and cm.status in ('accepted', 'pending')
      ) then raise exception 'Selected accounts cannot share this group because of block settings'; end if;
      insert into public.conversation_members (conversation_id, user_id, role, status)
      values (created_conversation, target_member, 'member', 'pending')
      on conflict do nothing;
    end if;
  end loop;
  return created_conversation;
end;
$$;

create or replace function public.mark_conversation_read(target_conversation uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.conversation_members
  set last_read_at = now()
  where conversation_id = target_conversation and user_id = auth.uid()
    and status in ('accepted', 'pending');
  if not found then raise exception 'Conversation access denied'; end if;
  update public.message_receipts r
  set delivered_at = coalesce(r.delivered_at, now()), read_at = now()
  from public.messages m
  where r.message_id = m.id and r.user_id = auth.uid()
    and m.conversation_id = target_conversation and m.sender <> auth.uid()
    and r.read_at is null;
end;
$$;

create or replace function public.mark_conversation_delivered(target_conversation uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_conversation_member(target_conversation) then raise exception 'Conversation access denied'; end if;
  update public.message_receipts r
  set delivered_at = now()
  from public.messages m
  where r.message_id = m.id and r.user_id = auth.uid()
    and m.conversation_id = target_conversation and m.sender <> auth.uid()
    and r.delivered_at is null;
end;
$$;

create or replace function public.respond_to_message_request(target_conversation uuid, accept_request boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.conversation_members
  set status = case when accept_request then 'accepted' else 'declined' end
  where conversation_id = target_conversation
    and user_id = auth.uid()
    and status = 'pending';
  if not found then raise exception 'This message request is no longer available'; end if;
  if accept_request then
    insert into public.message_receipts (message_id, user_id, delivered_at)
    select m.id, auth.uid(), now()
    from public.messages m
    where m.conversation_id = target_conversation and m.sender <> auth.uid()
    on conflict (message_id, user_id) do nothing;
  end if;
end;
$$;

create or replace function public.set_conversation_category(target_conversation uuid, target_category text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if target_category not in ('primary', 'general') then raise exception 'Invalid inbox category'; end if;
  update public.conversation_members
  set inbox_category = target_category
  where conversation_id = target_conversation and user_id = auth.uid() and status = 'accepted';
  if not found then raise exception 'Conversation access denied'; end if;
end;
$$;

create or replace function public.manage_group_member(target_conversation uuid, target_user uuid, operation text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_role text;
  is_group_conversation boolean;
  group_creator uuid;
  next_admin uuid;
begin
  select c.is_group, cm.role into is_group_conversation, current_role
  from public.conversations c
  join public.conversation_members cm on cm.conversation_id = c.id
  where c.id = target_conversation and cm.user_id = auth.uid() and cm.status = 'accepted';
  if not coalesce(is_group_conversation, false) then raise exception 'Group access required'; end if;

  if operation = 'add' then
    if current_role <> 'admin' then raise exception 'Only group admins can invite members'; end if;
    if not exists (select 1 from public.profiles p where p.id = target_user) then raise exception 'Account not found'; end if;
    if exists (
      select 1 from public.conversation_members cm
      join public.blocked_users b
        on (b.user_id = cm.user_id and b.blocked_user_id = target_user)
        or (b.user_id = target_user and b.blocked_user_id = cm.user_id)
      where cm.conversation_id = target_conversation and cm.status in ('accepted', 'pending')
    ) then raise exception 'This account cannot be added because of block settings'; end if;
    if exists (
      select 1 from public.blocked_users b
      where (b.user_id = auth.uid() and b.blocked_user_id = target_user)
         or (b.user_id = target_user and b.blocked_user_id = auth.uid())
    ) then raise exception 'This account cannot be invited'; end if;
    if exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = target_conversation and cm.user_id = target_user and cm.status = 'accepted'
    ) then raise exception 'This account is already a group member'; end if;
    insert into public.conversation_members (conversation_id, user_id, role, status)
    values (target_conversation, target_user, 'member', 'pending')
    on conflict (conversation_id, user_id) do update set status = 'pending'
      where public.conversation_members.status = 'declined';
  elsif operation = 'remove' then
    if current_role <> 'admin' and target_user <> auth.uid() then raise exception 'Only a group admin can remove other members'; end if;
    select created_by into group_creator from public.conversations where id = target_conversation;
    if target_user = group_creator then
      if target_user <> auth.uid() then raise exception 'The group creator cannot be removed'; end if;
      select user_id into next_admin from public.conversation_members
      where conversation_id = target_conversation and user_id <> target_user and status = 'accepted'
      order by joined_at limit 1;
      if next_admin is null then
        delete from public.conversations where id = target_conversation;
        return;
      end if;
      update public.conversation_members set role = 'admin'
      where conversation_id = target_conversation and user_id = next_admin;
      update public.conversations set created_by = next_admin where id = target_conversation;
    end if;
    delete from public.conversation_members where conversation_id = target_conversation and user_id = target_user;
    if not found then raise exception 'Group member not found'; end if;
  else
    raise exception 'Invalid member operation';
  end if;
end;
$$;

create or replace function public.update_group_details(target_conversation uuid, new_title text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if char_length(btrim(new_title)) not between 1 and 80 then raise exception 'Group name must contain 1 to 80 characters'; end if;
  update public.conversations c
  set title = btrim(new_title)
  where c.id = target_conversation and c.is_group
    and exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = c.id and cm.user_id = auth.uid()
        and cm.role = 'admin' and cm.status = 'accepted'
    );
  if not found then raise exception 'Group details can only be changed by an admin'; end if;
end;
$$;

create or replace function public.edit_message(target_message uuid, new_content text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if char_length(btrim(new_content)) not between 1 and 4000 then raise exception 'Message must contain 1 to 4000 characters'; end if;
  update public.messages
  set content = btrim(new_content), edited_at = now()
  where id = target_message and sender = auth.uid()
    and public.is_conversation_member(conversation_id);
  if not found then raise exception 'Message not found or edit not allowed'; end if;
end;
$$;

create or replace function public.block_message_user(target_user uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or target_user is null or target_user = auth.uid() then
    raise exception 'A valid account is required';
  end if;
  insert into public.blocked_users (user_id, blocked_user_id)
  values (auth.uid(), target_user) on conflict do nothing;
end;
$$;

create or replace function public.create_message_receipts()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.message_receipts (message_id, user_id)
  select new.id, cm.user_id
  from public.conversation_members cm
  join public.conversations c on c.id = cm.conversation_id
  where cm.conversation_id = new.conversation_id
    and cm.user_id <> new.sender
    and (cm.status = 'accepted' or (cm.status = 'pending' and not c.is_group))
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists messages_create_receipts on public.messages;
create trigger messages_create_receipts after insert on public.messages
for each row execute function public.create_message_receipts();

create table if not exists public.ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 100),
  content text not null check (char_length(content) between 1 and 1000),
  budget numeric(12, 2) not null check (budget > 0),
  audience text not null default 'All Pakistan',
  status text not null default 'draft' check (status in ('draft', 'active', 'paused')),
  created_at timestamptz not null default now()
);

create index if not exists posts_created_at_idx on public.posts(created_at desc);
create index if not exists listings_kind_created_at_idx on public.listings(kind, created_at desc);
create index if not exists conversations_user_a_idx on public.conversations(user_a);
create index if not exists conversations_user_b_idx on public.conversations(user_b);
create index if not exists messages_conversation_created_at_idx
  on public.messages(conversation_id, created_at);

alter table public.posts enable row level security;
alter table public.profiles enable row level security;
alter table public.post_likes enable row level security;
alter table public.post_comments enable row level security;
alter table public.post_reposts enable row level security;
alter table public.post_views enable row level security;
alter table public.listings enable row level security;
alter table public.saved_items enable row level security;
alter table public.follows enable row level security;
alter table public.listing_actions enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_reactions enable row level security;
alter table public.message_receipts enable row level security;
alter table public.blocked_users enable row level security;
alter table public.message_reports enable row level security;
alter table public.ad_campaigns enable row level security;

drop policy if exists "read profiles" on public.profiles;
create policy "read profiles" on public.profiles for select to anon, authenticated using (true);
drop policy if exists "edit own profile" on public.profiles;
create policy "edit own profile" on public.profiles for update to authenticated
  using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "Public posts are readable" on public.posts;
create policy "Public posts are readable" on public.posts for select using (true);
drop policy if exists "Users create own posts" on public.posts;
create policy "Users create own posts" on public.posts for insert to authenticated with check (auth.uid() = owner);
drop policy if exists "Users edit own posts" on public.posts;
create policy "Users edit own posts" on public.posts for update to authenticated
  using (auth.uid() = owner) with check (auth.uid() = owner);
drop policy if exists "Users delete own posts" on public.posts;
create policy "Users delete own posts" on public.posts for delete to authenticated using (auth.uid() = owner);

drop policy if exists "Likes are readable" on public.post_likes;
create policy "Likes are readable" on public.post_likes for select using (true);
drop policy if exists "Users like posts" on public.post_likes;
create policy "Users like posts" on public.post_likes for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users remove own likes" on public.post_likes;
create policy "Users remove own likes" on public.post_likes for delete to authenticated using (auth.uid() = user_id);

drop policy if exists "Comments are readable" on public.post_comments;
create policy "Comments are readable" on public.post_comments for select using (true);
drop policy if exists "Users comment as themselves" on public.post_comments;
create policy "Users comment as themselves" on public.post_comments for insert to authenticated with check (auth.uid() = owner);
drop policy if exists "Users delete own comments" on public.post_comments;
create policy "Users delete own comments" on public.post_comments for delete to authenticated using (auth.uid() = owner);

drop policy if exists "Reposts are readable" on public.post_reposts;
create policy "Reposts are readable" on public.post_reposts for select using (true);
drop policy if exists "Users create own reposts" on public.post_reposts;
create policy "Users create own reposts" on public.post_reposts for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users remove own reposts" on public.post_reposts;
create policy "Users remove own reposts" on public.post_reposts for delete to authenticated using (auth.uid() = user_id);

drop policy if exists "Listings are readable" on public.listings;
create policy "Listings are readable" on public.listings for select using (true);
drop policy if exists "Users create own listings" on public.listings;
create policy "Users create own listings" on public.listings for insert to authenticated with check (auth.uid() = owner);
drop policy if exists "Users edit own listings" on public.listings;
create policy "Users edit own listings" on public.listings for update to authenticated using (auth.uid() = owner) with check (auth.uid() = owner);
drop policy if exists "Users delete own listings" on public.listings;
create policy "Users delete own listings" on public.listings for delete to authenticated using (auth.uid() = owner);

drop policy if exists "Users read own saved items" on public.saved_items;
create policy "Users read own saved items" on public.saved_items for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users save own items" on public.saved_items;
create policy "Users save own items" on public.saved_items for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users unsave own items" on public.saved_items;
create policy "Users unsave own items" on public.saved_items for delete to authenticated using (auth.uid() = user_id);

drop policy if exists "Follows are readable" on public.follows;
create policy "Follows are readable" on public.follows for select using (true);
drop policy if exists "Users follow as themselves" on public.follows;
create policy "Users follow as themselves" on public.follows for insert to authenticated with check (auth.uid() = follower);
drop policy if exists "Users unfollow as themselves" on public.follows;
create policy "Users unfollow as themselves" on public.follows for delete to authenticated using (auth.uid() = follower);
drop policy if exists "Users remove their followers" on public.follows;
create policy "Users remove their followers" on public.follows for delete to authenticated using (auth.uid() = followed);

drop policy if exists "Users read relevant listing actions" on public.listing_actions;
create policy "Users read relevant listing actions" on public.listing_actions for select to authenticated
  using (
    auth.uid() = user_id
    or exists (select 1 from public.listings l where l.id = listing_id and l.owner = auth.uid())
  );
drop policy if exists "Users create own listing actions" on public.listing_actions;
create policy "Users create own listing actions" on public.listing_actions for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users remove own listing actions" on public.listing_actions;
create policy "Users remove own listing actions" on public.listing_actions for delete to authenticated using (auth.uid() = user_id);

drop policy if exists "Conversation participants can read" on public.conversations;
create policy "Conversation participants can read" on public.conversations for select to authenticated
  using (public.is_conversation_member(id));

drop policy if exists "Conversation members can read members" on public.conversation_members;
create policy "Conversation members can read members" on public.conversation_members for select to authenticated
  using (public.is_conversation_member(conversation_id));
drop policy if exists "Conversation participants can read messages" on public.messages;
create policy "Conversation participants can read messages" on public.messages for select to authenticated
  using (public.can_read_conversation_messages(conversation_id));

drop policy if exists "Participants send messages as themselves" on public.messages;
create policy "Participants send messages as themselves" on public.messages for insert to authenticated
  with check (
    auth.uid() = sender
    and public.is_conversation_member(conversation_id)
    and exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = public.messages.conversation_id
        and cm.user_id = auth.uid() and cm.status = 'accepted'
    )
    and exists (
      select 1 from public.conversation_members recipient
      where recipient.conversation_id = public.messages.conversation_id
        and recipient.user_id <> auth.uid()
        and recipient.status in ('accepted', 'pending')
    )
    and (
      attachment_path is null
      or ((storage.foldername(public.messages.attachment_path))[1] = public.messages.conversation_id::text
        and (storage.foldername(public.messages.attachment_path))[2] = auth.uid()::text)
    )
    and (
      reply_to is null
      or exists (
        select 1 from public.messages parent
        where parent.id = public.messages.reply_to
          and parent.conversation_id = public.messages.conversation_id
      )
    )
    and (
      forwarded_from is null
      or exists (
        select 1 from public.messages original
        where original.id = public.messages.forwarded_from
          and public.can_read_conversation_messages(original.conversation_id)
      )
    )
    and (
      shared_post_id is null
      or exists (
        select 1 from public.posts p
        where p.id = public.messages.shared_post_id
          and ((public.messages.message_type = 'reel' and p.media_type = 'video')
            or (public.messages.message_type = 'post' and p.media_type <> 'video'))
      )
    )
  );
drop policy if exists "Users delete own messages" on public.messages;
create policy "Users delete own messages" on public.messages for delete to authenticated
  using (sender = auth.uid() and public.is_conversation_member(conversation_id));

drop policy if exists "Participants read reactions" on public.message_reactions;
create policy "Participants read reactions" on public.message_reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and public.can_read_conversation_messages(m.conversation_id)));
drop policy if exists "Users react as themselves" on public.message_reactions;
create policy "Users react as themselves" on public.message_reactions for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.messages m where m.id = message_id and public.can_read_conversation_messages(m.conversation_id)));
drop policy if exists "Users update own reactions" on public.message_reactions;
create policy "Users update own reactions" on public.message_reactions for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (select 1 from public.messages m where m.id = message_id and public.can_read_conversation_messages(m.conversation_id)));
drop policy if exists "Users remove own reactions" on public.message_reactions;
create policy "Users remove own reactions" on public.message_reactions for delete to authenticated
  using (
    user_id = auth.uid()
    and exists (
      select 1 from public.messages m
      where m.id = public.message_reactions.message_id
        and public.can_read_conversation_messages(m.conversation_id)
    )
  );

drop policy if exists "Users read own message receipts" on public.message_receipts;
create policy "Users read own message receipts" on public.message_receipts for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = public.message_receipts.message_id
        and public.can_read_conversation_messages(m.conversation_id)
        and (public.message_receipts.user_id = auth.uid() or m.sender = auth.uid())
    )
  );
drop policy if exists "Users read own blocked accounts" on public.blocked_users;
create policy "Users read own blocked accounts" on public.blocked_users for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "Users manage own blocked accounts" on public.blocked_users;
create policy "Users manage own blocked accounts" on public.blocked_users for delete to authenticated
  using (user_id = auth.uid());
drop policy if exists "Users report message senders" on public.message_reports;
create policy "Users report message senders" on public.message_reports for insert to authenticated
  with check (
    reporter_id = auth.uid()
    and reporter_id <> reported_user_id
    and (
      message_id is null
      or exists (
        select 1 from public.messages m
        where m.id = message_id and m.sender = reported_user_id
          and public.can_read_conversation_messages(m.conversation_id)
      )
    )
  );

drop policy if exists "Users manage own campaigns" on public.ad_campaigns;
create policy "Users manage own campaigns" on public.ad_campaigns for all to authenticated
  using (auth.uid() = owner) with check (auth.uid() = owner);

create or replace function public.record_reel_view(target_post uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  viewer uuid := auth.uid();
  current_count integer;
begin
  if viewer is null then
    raise exception 'Authentication is required to record a reel view';
  end if;
  if not exists (
    select 1 from public.posts where id = target_post and media_type = 'video' and media_url is not null
  ) then
    raise exception 'Reel not found';
  end if;

  insert into public.post_views (post_id, viewer_id)
  values (target_post, viewer)
  on conflict (post_id, viewer_id) do nothing;

  if found then
    update public.posts set view_count = view_count + 1 where id = target_post
    returning view_count into current_count;
  else
    select view_count into current_count from public.posts where id = target_post;
  end if;
  return current_count;
end;
$$;

revoke all on function public.record_reel_view(uuid) from public;
grant execute on function public.record_reel_view(uuid) to authenticated;

grant select on public.posts, public.post_likes, public.post_comments, public.post_reposts, public.listings, public.follows to anon, authenticated;
grant select on public.profiles to anon, authenticated;
revoke update on public.profiles from authenticated;
grant update (
  username, name, headline, bio, skills, location, is_private,
  avatar_url, cover_url, website, instagram_url, linkedin_url, youtube_url,
  links, message_privacy, updated_at
) on public.profiles to authenticated;
grant insert, update, delete on public.posts to authenticated;
grant insert, delete on public.post_likes, public.post_comments, public.post_reposts to authenticated;
grant insert, update, delete on public.listings to authenticated;
grant select, insert, delete on public.saved_items, public.follows, public.listing_actions to authenticated;
grant select on public.conversations to authenticated;
grant select on public.conversation_members, public.messages, public.message_reactions, public.message_receipts, public.blocked_users to authenticated;
grant select, insert, delete on public.messages to authenticated;
grant insert, update, delete on public.message_reactions to authenticated;
grant delete on public.blocked_users to authenticated;
grant insert on public.message_reports to authenticated;
grant select, insert, update, delete on public.ad_campaigns to authenticated;
revoke insert, update, delete on public.conversations, public.conversation_members, public.message_receipts from authenticated;
revoke update on public.messages from authenticated;

revoke all on function public.start_conversation(uuid, uuid) from public;
revoke all on function public.create_group_conversation(uuid[], text) from public;
revoke all on function public.mark_conversation_read(uuid) from public;
revoke all on function public.mark_conversation_delivered(uuid) from public;
revoke all on function public.respond_to_message_request(uuid, boolean) from public;
revoke all on function public.set_conversation_category(uuid, text) from public;
revoke all on function public.edit_message(uuid, text) from public;
revoke all on function public.block_message_user(uuid) from public;
grant execute on function public.start_conversation(uuid, uuid) to authenticated;
grant execute on function public.create_group_conversation(uuid[], text) to authenticated;
grant execute on function public.mark_conversation_read(uuid) to authenticated;
grant execute on function public.mark_conversation_delivered(uuid) to authenticated;
grant execute on function public.respond_to_message_request(uuid, boolean) to authenticated;
grant execute on function public.set_conversation_category(uuid, text) to authenticated;
revoke all on function public.manage_group_member(uuid, uuid, text) from public;
revoke all on function public.update_group_details(uuid, text) from public;
grant execute on function public.manage_group_member(uuid, uuid, text) to authenticated;
grant execute on function public.update_group_details(uuid, text) to authenticated;
grant execute on function public.edit_message(uuid, text) to authenticated;
grant execute on function public.block_message_user(uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('trelqo-dm', 'trelqo-dm', false, 26214400, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'video/mp4', 'video/webm', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg'
])
on conflict (id) do update set
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Conversation members read private attachments" on storage.objects;
create policy "Conversation members read private attachments" on storage.objects for select to authenticated
  using (
    bucket_id = 'trelqo-dm'
    and public.is_uuid((storage.foldername(name))[1])
    and public.can_read_conversation_messages(((storage.foldername(name))[1])::uuid)
  );
drop policy if exists "Members upload own conversation attachments" on storage.objects;
create policy "Members upload own conversation attachments" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'trelqo-dm'
    and public.is_uuid((storage.foldername(name))[1])
    and (storage.foldername(name))[2] = auth.uid()::text
    and exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = ((storage.foldername(name))[1])::uuid
        and cm.user_id = auth.uid() and cm.status = 'accepted'
        and public.is_conversation_member(cm.conversation_id)
    )
  );
drop policy if exists "Users delete own conversation attachments" on storage.objects;
create policy "Users delete own conversation attachments" on storage.objects for delete to authenticated
  using (bucket_id = 'trelqo-dm' and (storage.foldername(name))[2] = auth.uid()::text);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
        alter publication supabase_realtime add table public.messages;
      end if;
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_reactions') then
        alter publication supabase_realtime add table public.message_reactions;
      end if;
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_receipts') then
        alter publication supabase_realtime add table public.message_receipts;
      end if;
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_members') then
        alter publication supabase_realtime add table public.conversation_members;
      end if;
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations') then
        alter publication supabase_realtime add table public.conversations;
      end if;
    exception when insufficient_privilege then
      raise warning 'TRELQO tables could not be added to supabase_realtime because the SQL role does not own them. Add messages, message_reactions, message_receipts, conversation_members, and conversations to the publication in Supabase Dashboard > Database > Publications.';
    end;
  end if;
end;
$$;

do $$
begin
  begin
    drop policy if exists "TRELQO conversation members can subscribe" on realtime.messages;
    create policy "TRELQO conversation members can subscribe" on realtime.messages
      for select to authenticated
      using (
        case
          when realtime.topic() like 'conversation:%'
            and public.is_uuid(split_part(realtime.topic(), ':', 2))
          then public.can_read_conversation_messages(split_part(realtime.topic(), ':', 2)::uuid)
          else false
        end
      );
    drop policy if exists "TRELQO accepted members can broadcast typing" on realtime.messages;
    create policy "TRELQO accepted members can broadcast typing" on realtime.messages
      for insert to authenticated
      with check (
        case
          when realtime.topic() like 'conversation:%'
            and public.is_uuid(split_part(realtime.topic(), ':', 2))
          then exists (
            select 1 from public.conversation_members cm
            where cm.conversation_id = split_part(realtime.topic(), ':', 2)::uuid
              and cm.user_id = auth.uid() and cm.status = 'accepted'
              and public.is_conversation_member(cm.conversation_id)
          )
          else false
        end
      );
  exception when insufficient_privilege then
    raise warning 'The SQL role cannot manage policies on realtime.messages. Ask the Supabase project owner to apply the TRELQO private-channel policies; private typing/presence authorization will remain unavailable until then.';
  end;
end;
$$;

-- Remove the bucket-specific cap; Supabase's project/plan upload limit still applies.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'trelqo-media',
  'trelqo-media',
  true,
  null,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = null,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'];

drop policy if exists "TRELQO media is public" on storage.objects;
create policy "TRELQO media is public" on storage.objects for select
  using (bucket_id = 'trelqo-media');
drop policy if exists "Users upload own TRELQO media" on storage.objects;
create policy "Users upload own TRELQO media" on storage.objects for insert to authenticated
  with check (bucket_id = 'trelqo-media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users update own TRELQO media" on storage.objects;
create policy "Users update own TRELQO media" on storage.objects for update to authenticated
  using (bucket_id = 'trelqo-media' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'trelqo-media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users delete own TRELQO media" on storage.objects;
create policy "Users delete own TRELQO media" on storage.objects for delete to authenticated
  using (bucket_id = 'trelqo-media' and (storage.foldername(name))[1] = auth.uid()::text);

notify pgrst, 'reload schema';
