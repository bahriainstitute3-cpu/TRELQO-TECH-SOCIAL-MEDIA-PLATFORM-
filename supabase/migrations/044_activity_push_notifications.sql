begin;

-- Activity notifications are inserted by the database so each recipient is
-- selected from the authoritative post/conversation records. This file is
-- intentionally not applied by the app build.
create or replace function public.trelqo_notify_post_like()
returns trigger language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare recipient uuid; actor_name text;
begin
  select p.owner into recipient from public.posts p where p.id = new.post_id;
  if recipient is null or recipient = new.user_id then return new; end if;
  if exists (select 1 from public.blocked_users b where (b.user_id = new.user_id and b.blocked_user_id = recipient) or (b.user_id = recipient and b.blocked_user_id = new.user_id)) then return new; end if;
  select coalesce(p.name, p.username, 'Someone') into actor_name from public.profiles p where p.id = new.user_id and p.account_status = 'active';
  if actor_name is null then return new; end if;
  insert into public.notifications (user_id, actor_id, kind, title, body, target_type, target_id)
  values (recipient, new.user_id, 'post_like', actor_name || ' liked your post', '', 'post', new.post_id::text);
  return new;
end;
$$;

create or replace function public.trelqo_notify_post_comment()
returns trigger language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare recipient uuid; actor_name text; notification_kind text;
begin
  select p.owner into recipient from public.posts p where p.id = new.post_id;
  if new.parent_id is not null then
    select c.owner into recipient from public.post_comments c where c.id = new.parent_id;
    notification_kind := 'comment_reply';
  else notification_kind := 'post_comment'; end if;
  if recipient is null or recipient = new.owner then return new; end if;
  if exists (select 1 from public.blocked_users b where (b.user_id = new.owner and b.blocked_user_id = recipient) or (b.user_id = recipient and b.blocked_user_id = new.owner)) then return new; end if;
  select coalesce(p.name, p.username, 'Someone') into actor_name from public.profiles p where p.id = new.owner and p.account_status = 'active';
  if actor_name is null then return new; end if;
  insert into public.notifications (user_id, actor_id, kind, title, body, target_type, target_id)
  values (recipient, new.owner, notification_kind, case when notification_kind = 'comment_reply' then actor_name || ' replied to your comment' else actor_name || ' commented on your post' end, left(coalesce(new.content, ''), 240), 'post', new.post_id::text);
  return new;
end;
$$;

create or replace function public.trelqo_notify_message()
returns trigger language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
declare recipient record; actor_name text; message_preview text;
begin
  select coalesce(p.name, p.username, 'Someone') into actor_name from public.profiles p where p.id = new.sender and p.account_status = 'active';
  if actor_name is null then return new; end if;
  message_preview := case when new.message_type in ('text', 'link') then left(coalesce(new.content, ''), 240) else 'Sent an attachment' end;
  for recipient in
    select cm.user_id from public.conversation_members cm
    where cm.conversation_id = new.conversation_id and cm.user_id <> new.sender and cm.status in ('accepted', 'pending')
      and not exists (select 1 from public.blocked_users b where (b.user_id = new.sender and b.blocked_user_id = cm.user_id) or (b.user_id = cm.user_id and b.blocked_user_id = new.sender))
  loop
    insert into public.notifications (user_id, actor_id, kind, title, body, target_type, target_id)
    values (recipient.user_id, new.sender, 'message', actor_name || ' sent you a message', message_preview, 'conversation', new.conversation_id::text);
  end loop;
  return new;
end;
$$;

drop trigger if exists post_likes_notify_activity on public.post_likes;
create trigger post_likes_notify_activity after insert on public.post_likes
for each row execute function public.trelqo_notify_post_like();
drop trigger if exists post_comments_notify_activity on public.post_comments;
create trigger post_comments_notify_activity after insert on public.post_comments
for each row execute function public.trelqo_notify_post_comment();
drop trigger if exists messages_notify_activity on public.messages;
create trigger messages_notify_activity after insert on public.messages
for each row execute function public.trelqo_notify_message();

revoke all on function public.trelqo_notify_post_like() from public, anon, authenticated;
revoke all on function public.trelqo_notify_post_comment() from public, anon, authenticated;
revoke all on function public.trelqo_notify_message() from public, anon, authenticated;

commit;
