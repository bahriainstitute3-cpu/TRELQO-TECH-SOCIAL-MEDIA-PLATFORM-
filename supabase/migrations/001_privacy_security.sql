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

revoke all on function public.is_active_user() from public;
grant execute on function public.is_active_user() to anon, authenticated;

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

revoke all on function public.can_view_post(uuid) from public;
grant execute on function public.can_view_post(uuid) to anon, authenticated;

create or replace function public.can_access_media(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select
    exists (
      select 1 from public.profiles p
      where right(p.avatar_url, length(object_name) + 1) = '/' || object_name
         or right(p.cover_url, length(object_name) + 1) = '/' || object_name
    )
    or exists (
      select 1 from public.posts p
      where right(p.media_url, length(object_name) + 1) = '/' || object_name
        and public.can_view_post(p.id)
    );
$$;

revoke all on function public.can_access_media(text) from public;
grant execute on function public.can_access_media(text) to anon, authenticated;

update storage.buckets set public = false where id = 'trelqo-media';
drop policy if exists "TRELQO media is public" on storage.objects;
create policy "Media follows post visibility" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'trelqo-media' and public.can_access_media(name));

create or replace function public.assert_follow_row()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  actor uuid := auth.uid();
  target uuid := case when tg_op = 'INSERT' then new.followed else new.followed end;
begin
  if actor is null or not public.is_active_user() then
    raise exception 'Account is not active';
  end if;
  if new.follower = new.followed then
    raise exception 'You cannot follow yourself';
  end if;
  if not exists (select 1 from public.profiles p where p.id = target and p.account_status = 'active') then
    raise exception 'This account is not available';
  end if;
  if exists (
    select 1 from public.blocked_users b
    where (b.user_id = actor and b.blocked_user_id = new.followed)
       or (b.user_id = new.followed and b.blocked_user_id = actor)
  ) then
    raise exception 'This action is unavailable for this account';
  end if;
  return new;
end;
$$;

create or replace function public.assert_follow_request_row()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  actor uuid := auth.uid();
  target uuid := new.target;
begin
  if actor is null or not public.is_active_user() then
    raise exception 'Account is not active';
  end if;
  if tg_op = 'INSERT' and new.requester <> actor then
    raise exception 'Follow requests must be created by the requester';
  end if;
  if new.requester = new.target then
    raise exception 'You cannot request to follow yourself';
  end if;
  if not exists (select 1 from public.profiles p where p.id = target and p.account_status = 'active') then
    raise exception 'This account is not available';
  end if;
  if exists (
    select 1 from public.blocked_users b
    where (b.user_id = actor and b.blocked_user_id = new.target)
       or (b.user_id = new.target and b.blocked_user_id = actor)
  ) then
    raise exception 'This action is unavailable for this account';
  end if;
  return new;
end;
$$;

create or replace function public.assert_conversation_member_row()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  actor uuid := auth.uid();
  other uuid;
begin
  if actor is null or not public.is_active_user() then
    raise exception 'Account is not active';
  end if;
  if not exists (select 1 from public.profiles p where p.id = new.user_id and p.account_status = 'active') then
    raise exception 'This account is not available';
  end if;
  if exists (
    select 1 from public.conversation_members cm
    join public.profiles p on p.id = cm.user_id
    where cm.conversation_id = new.conversation_id and p.account_status <> 'active'
  ) then
    raise exception 'This conversation contains an inactive account';
  end if;
  select cm.user_id into other
  from public.conversation_members cm
  where cm.conversation_id = new.conversation_id and cm.user_id <> new.user_id
  limit 1;
  if other is not null then
    if not exists (select 1 from public.profiles p where p.id = other and p.account_status = 'active') then
      raise exception 'This account is not available';
    end if;
    if exists (
      select 1 from public.blocked_users b
      where (b.user_id = actor and b.blocked_user_id = other)
         or (b.user_id = other and b.blocked_user_id = actor)
    ) then
      raise exception 'Messaging is unavailable for this account';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.assert_message_row()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or not public.is_active_user() then
    raise exception 'Account is not active';
  end if;
  if new.sender <> actor then
    raise exception 'Messages must be sent by their author';
  end if;
  if exists (
    select 1
    from public.conversation_members cm
    join public.profiles p on p.id = cm.user_id
    where cm.conversation_id = new.conversation_id and p.account_status <> 'active'
  ) then
    raise exception 'This conversation contains an inactive account';
  end if;
  if exists (
    select 1
    from public.conversation_members cm
    join public.blocked_users b
      on (b.user_id = new.sender and b.blocked_user_id = cm.user_id)
      or (b.user_id = cm.user_id and b.blocked_user_id = new.sender)
    where cm.conversation_id = new.conversation_id and cm.user_id <> new.sender
  ) then
    raise exception 'Messaging is unavailable for this account';
  end if;
  return new;
end;
$$;

create or replace function public.assert_post_owner_active()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = new.owner and p.account_status = 'active') then
    raise exception 'Account is not active';
  end if;
  return new;
end;
$$;

create or replace function public.assert_order_active()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = new.user_id and p.account_status = 'active') then
    raise exception 'Account is not active';
  end if;
  return new;
end;
$$;

create or replace function public.assert_booking_active()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = new.user_id and p.account_status = 'active') then
    raise exception 'Account is not active';
  end if;
  return new;
end;
$$;

create or replace function public.assert_application_active()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = new.user_id and p.account_status = 'active') then
    raise exception 'Account is not active';
  end if;
  return new;
end;
$$;

create or replace function public.assert_report_active()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = new.reporter_id and p.account_status = 'active') then
    raise exception 'Account is not active';
  end if;
  return new;
end;
$$;

drop trigger if exists follows_active_guard on public.follows;
create trigger follows_active_guard
before insert or update on public.follows
for each row execute function public.assert_follow_row();

drop trigger if exists follow_requests_active_guard on public.follow_requests;
create trigger follow_requests_active_guard
before insert or update on public.follow_requests
for each row execute function public.assert_follow_request_row();

drop trigger if exists conversation_members_active_guard on public.conversation_members;
create trigger conversation_members_active_guard
before insert on public.conversation_members
for each row execute function public.assert_conversation_member_row();

drop trigger if exists messages_active_guard on public.messages;
create trigger messages_active_guard
before insert on public.messages
for each row execute function public.assert_message_row();

drop trigger if exists posts_owner_active_guard on public.posts;
create trigger posts_owner_active_guard
before insert or update on public.posts
for each row execute function public.assert_post_owner_active();

drop trigger if exists orders_active_guard on public.orders;
create trigger orders_active_guard
before insert on public.orders
for each row execute function public.assert_order_active();

drop trigger if exists service_bookings_active_guard on public.service_bookings;
create trigger service_bookings_active_guard
before insert on public.service_bookings
for each row execute function public.assert_booking_active();

drop trigger if exists job_applications_active_guard on public.job_applications;
create trigger job_applications_active_guard
before insert on public.job_applications
for each row execute function public.assert_application_active();

drop trigger if exists reports_active_guard on public.reports;
create trigger reports_active_guard
before insert on public.reports
for each row execute function public.assert_report_active();

drop trigger if exists message_reports_active_guard on public.message_reports;
create trigger message_reports_active_guard
before insert on public.message_reports
for each row execute function public.assert_report_active();

drop policy if exists "edit own profile" on public.profiles;
create policy "edit own profile" on public.profiles for update to authenticated
  using (auth.uid() = id and public.is_active_user())
  with check (auth.uid() = id and public.is_active_user());

drop policy if exists "Public posts are readable" on public.posts;
create policy "Visible posts are readable" on public.posts
  for select to authenticated using (public.can_view_post(id));

drop policy if exists "Users create own posts" on public.posts;
create policy "Users create own posts" on public.posts
  for insert to authenticated with check (auth.uid() = owner and public.is_active_user());

drop policy if exists "Users edit own posts" on public.posts;
create policy "Users edit own posts" on public.posts
  for update to authenticated
  using (auth.uid() = owner and public.is_active_user())
  with check (auth.uid() = owner and public.is_active_user());

drop policy if exists "Users delete own posts" on public.posts;
create policy "Users delete own posts" on public.posts
  for delete to authenticated using (auth.uid() = owner and public.is_active_user());

drop policy if exists "Likes are readable" on public.post_likes;
create policy "Likes are readable on visible posts" on public.post_likes
  for select to authenticated using (
    exists (select 1 from public.posts p where p.id = post_id and public.can_view_post(p.id))
  );

drop policy if exists "Users like posts" on public.post_likes;
create policy "Users like visible posts" on public.post_likes
  for insert to authenticated
  with check (auth.uid() = user_id and public.is_active_user() and exists (
    select 1 from public.posts p where p.id = post_id and public.can_view_post(p.id)
  ));

drop policy if exists "Users remove own likes" on public.post_likes;
create policy "Users remove own likes" on public.post_likes
  for delete to authenticated using (auth.uid() = user_id and public.is_active_user());

drop policy if exists "Comments are readable" on public.post_comments;
create policy "Comments are readable on visible posts" on public.post_comments
  for select to authenticated using (
    exists (select 1 from public.posts p where p.id = post_id and public.can_view_post(p.id))
  );

drop policy if exists "Users comment as themselves" on public.post_comments;
create policy "Users comment on visible posts" on public.post_comments
  for insert to authenticated
  with check (
    auth.uid() = owner
    and public.is_active_user()
    and exists (select 1 from public.posts p where p.id = post_id and public.can_view_post(p.id))
  );

drop policy if exists "Users delete own comments" on public.post_comments;
create policy "Users delete own comments" on public.post_comments
  for delete to authenticated using (auth.uid() = owner and public.is_active_user());

drop policy if exists "Reposts are readable" on public.post_reposts;
create policy "Reposts are readable on visible posts" on public.post_reposts
  for select to authenticated using (
    exists (select 1 from public.posts p where p.id = post_id and public.can_view_post(p.id))
  );

drop policy if exists "Users create own reposts" on public.post_reposts;
create policy "Users create own reposts" on public.post_reposts
  for insert to authenticated
  with check (auth.uid() = user_id and public.is_active_user() and exists (
    select 1 from public.posts p where p.id = post_id and public.can_view_post(p.id)
  ));

drop policy if exists "Users remove own reposts" on public.post_reposts;
create policy "Users remove own reposts" on public.post_reposts
  for delete to authenticated using (auth.uid() = user_id and public.is_active_user());

drop policy if exists "Follows are readable" on public.follows;
create policy "Users read their own relationships" on public.follows
  for select to authenticated
  using ((follower = auth.uid() or followed = auth.uid()) and public.is_active_user());

drop policy if exists "Users follow as themselves" on public.follows;
create policy "Users follow as themselves" on public.follows
  for insert to authenticated with check (auth.uid() = follower and public.is_active_user());

drop policy if exists "Users unfollow as themselves" on public.follows;
create policy "Users unfollow as themselves" on public.follows
  for delete to authenticated using (auth.uid() = follower and public.is_active_user());

drop policy if exists "Users remove their followers" on public.follows;
create policy "Users remove their followers" on public.follows
  for delete to authenticated using (auth.uid() = followed and public.is_active_user());

drop policy if exists "Requester cancels own request" on public.follow_requests;
create policy "Requester cancels own request" on public.follow_requests
  for delete to authenticated using (requester = auth.uid() and public.is_active_user());

drop policy if exists "Conversation participants can read" on public.conversations;
create policy "Conversation participants can read" on public.conversations
  for select to authenticated using (public.is_conversation_member(id));

drop policy if exists "Conversation members can read members" on public.conversation_members;
create policy "Conversation members can read members" on public.conversation_members
  for select to authenticated using (public.is_conversation_member(conversation_id));

drop policy if exists "Conversation participants can read messages" on public.messages;
create policy "Conversation participants can read messages" on public.messages
  for select to authenticated using (public.can_read_conversation_messages(conversation_id));

drop policy if exists "Participants send messages as themselves" on public.messages;
create policy "Participants send messages as themselves" on public.messages
  for insert to authenticated
  with check (
    auth.uid() = sender
    and public.is_active_user()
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
      or ((storage.foldername(public.messages.attachment_path))[1] = public.messages.conversation_id::text)
        and ((storage.foldername(public.messages.attachment_path))[2] = auth.uid()::text)
    )
    and (
      public.messages.shared_post_id is null
      or exists (
        select 1 from public.posts p
        where p.id = public.messages.shared_post_id
          and ((public.messages.message_type = 'reel' and p.media_type = 'video')
            or (public.messages.message_type = 'post' and p.media_type <> 'video'))
      )
    )
  );

drop policy if exists "Users delete own messages" on public.messages;
create policy "Users delete own messages" on public.messages
  for delete to authenticated using (sender = auth.uid() and public.is_active_user() and public.is_conversation_member(conversation_id));

drop policy if exists "Participants read reactions" on public.message_reactions;
create policy "Participants read reactions" on public.message_reactions
  for select to authenticated using (
    exists (select 1 from public.messages m where m.id = message_id and public.can_read_conversation_messages(m.conversation_id))
  );

drop policy if exists "Users react as themselves" on public.message_reactions;
create policy "Users react as themselves" on public.message_reactions
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.is_active_user()
    and exists (select 1 from public.messages m where m.id = message_id and public.can_read_conversation_messages(m.conversation_id))
  );

drop policy if exists "Users update own reactions" on public.message_reactions;
create policy "Users update own reactions" on public.message_reactions
  for update to authenticated
  using (user_id = auth.uid() and public.is_active_user())
  with check (user_id = auth.uid() and public.is_active_user() and exists (
    select 1 from public.messages m where m.id = message_id and public.can_read_conversation_messages(m.conversation_id)
  ));

drop policy if exists "Users remove own reactions" on public.message_reactions;
create policy "Users remove own reactions" on public.message_reactions
  for delete to authenticated using (user_id = auth.uid() and public.is_active_user() and exists (
    select 1 from public.messages m where m.id = message_id and public.can_read_conversation_messages(m.conversation_id)
  ));

drop policy if exists "Users create own reports" on public.reports;
create policy "Users create own reports" on public.reports
  for insert to authenticated with check (reporter_id = auth.uid() and public.is_active_user());

drop policy if exists "Users report message senders" on public.message_reports;
create policy "Users report message senders" on public.message_reports
  for insert to authenticated with check (
    reporter_id = auth.uid()
    and public.is_active_user()
    and exists (
      select 1 from public.messages m
      where m.id = message_id and m.sender = reported_user_id
        and public.can_read_conversation_messages(m.conversation_id)
    )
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
    select 1
    from public.conversation_members cm
    join public.profiles me on me.id = cm.user_id
    where cm.conversation_id = target_conversation
      and cm.user_id = auth.uid()
      and cm.status in ('accepted', 'pending')
      and me.account_status = 'active'
      and public.is_active_user()
      and not exists (
        select 1
        from public.conversation_members other_member
        join public.profiles other_profile on other_profile.id = other_member.user_id
        join public.blocked_users b
          on (b.user_id = auth.uid() and b.blocked_user_id = other_member.user_id)
          or (b.user_id = other_member.user_id and b.blocked_user_id = auth.uid())
        where other_member.conversation_id = cm.conversation_id
          and other_member.user_id <> auth.uid()
          and other_member.status in ('accepted', 'pending')
      )
      and not exists (
        select 1
        from public.conversation_members other_member
        join public.profiles other_profile on other_profile.id = other_member.user_id
        where other_member.conversation_id = cm.conversation_id
          and other_member.user_id <> auth.uid()
          and other_member.status in ('accepted', 'pending')
          and other_profile.account_status <> 'active'
      )
  );
$$;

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
    where cm.conversation_id = target_conversation
      and cm.user_id = auth.uid()
      and (cm.status = 'accepted' or (cm.status = 'pending' and not c.is_group))
      and public.is_conversation_member(target_conversation)
  );
$$;

create or replace function public.get_profile_counts(target_user uuid)
returns table (followers bigint, following bigint, posts bigint, reels bigint)
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select
    (select count(*) from public.follows f where f.followed = target_user),
    (select count(*) from public.follows f where f.follower = target_user),
    (select count(*) from public.posts p where p.owner = target_user and p.media_type <> 'video'),
    (select count(*) from public.posts p where p.owner = target_user and p.media_type = 'video' and p.media_url is not null);
$$;

create or replace function public.get_profile_connections(target_user uuid, kind text)
returns table (id uuid, username text, name text, avatar_url text)
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select p.id, p.username, p.name, p.avatar_url
  from public.profiles p
  join public.follows f
    on (kind = 'followers' and f.followed = target_user and f.follower = p.id)
    or (kind = 'following' and f.follower = target_user and f.followed = p.id)
  where public.is_active_user()
    and p.id <> target_user
    and exists (select 1 from public.profiles t where t.id = target_user and t.account_status = 'active')
    and (
      public.is_admin()
      or not exists (select 1 from public.profiles t where t.id = target_user and t.is_private)
      or exists (select 1 from public.follows me where me.follower = auth.uid() and me.followed = target_user)
      or exists (select 1 from public.follows me where me.follower = target_user and me.followed = auth.uid())
    )
    and not exists (
      select 1 from public.blocked_users b
      where (b.user_id = auth.uid() and b.blocked_user_id = target_user)
         or (b.user_id = target_user and b.blocked_user_id = auth.uid())
    )
  order by p.name;
$$;

create or replace function public.block_message_user(target_user uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  me uuid := auth.uid();
begin
  if me is null or not public.is_active_user() then
    raise exception 'Account is not active';
  end if;
  if target_user is null or target_user = me then
    raise exception 'A valid account is required';
  end if;
  if not exists (select 1 from public.profiles p where p.id = target_user and p.account_status = 'active') then
    raise exception 'This account is not available';
  end if;
  insert into public.blocked_users (user_id, blocked_user_id) values (me, target_user)
  on conflict do nothing;
  delete from public.follows
  where (follower = me and followed = target_user)
     or (follower = target_user and followed = me);
  delete from public.follow_requests
  where (requester = me and target = target_user)
     or (requester = target_user and target = me);
end;
$$;

create or replace function public.unblock_user(target_user uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Account is not active';
  end if;
  if target_user is null or target_user = auth.uid() then
    raise exception 'A valid account is required';
  end if;
  delete from public.blocked_users
  where user_id = auth.uid() and blocked_user_id = target_user;
end;
$$;

revoke all on function public.get_profile_counts(uuid) from public;
revoke all on function public.get_profile_connections(uuid, text) from public;
grant execute on function public.get_profile_counts(uuid) to authenticated;
grant execute on function public.get_profile_connections(uuid, text) to authenticated;
grant execute on function public.block_message_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;

revoke select on public.posts, public.post_likes, public.post_comments, public.post_reposts, public.follows from anon;

commit;