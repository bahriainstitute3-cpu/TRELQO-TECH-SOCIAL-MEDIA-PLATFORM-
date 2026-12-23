begin;

create or replace function public.notify_content_mentions(
  target_content text,
  target_actor uuid,
  target_kind text,
  target_type text,
  target_id text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  mentioned_username text;
  recipient_id uuid;
  actor_name text;
begin
  if target_actor is null or char_length(coalesce(target_content, '')) = 0 then
    return;
  end if;

  select coalesce(p.name, p.username, 'A member')
    into actor_name
    from public.profiles p
   where p.id = target_actor;

  for mentioned_username in
    select distinct lower(matches[1])
      from regexp_matches(target_content, '@([A-Za-z0-9_]{3,30})', 'g') as mention_parts(matches)
  loop
    select p.id
      into recipient_id
      from public.profiles p
     where lower(p.username) = mentioned_username
       and p.id <> target_actor
     limit 1;

    if recipient_id is not null then
      insert into public.notifications (user_id, actor_id, kind, title, body, target_type, target_id)
      values (
        recipient_id,
        target_actor,
        'system',
        'You were mentioned',
        left(actor_name || ' mentioned you in a ' || target_kind || '.', 500),
        target_type,
        target_id
      );
    end if;
    recipient_id := null;
  end loop;
end;
$$;

create or replace function public.notify_post_mentions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  perform public.notify_content_mentions(new.content, new.owner, 'post', 'post', new.id::text);
  return new;
end;
$$;

create or replace function public.notify_comment_mentions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  perform public.notify_content_mentions(new.content, new.owner, 'comment', 'post', new.post_id::text);
  return new;
end;
$$;

create or replace function public.notify_story_mentions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  perform public.notify_content_mentions(new.caption, new.owner, 'story', 'story', new.id::text);
  return new;
end;
$$;

drop trigger if exists posts_notify_mentions on public.posts;
create trigger posts_notify_mentions after insert on public.posts
for each row execute function public.notify_post_mentions();

drop trigger if exists post_comments_notify_mentions on public.post_comments;
create trigger post_comments_notify_mentions after insert on public.post_comments
for each row execute function public.notify_comment_mentions();

drop trigger if exists stories_notify_mentions on public.stories;
create trigger stories_notify_mentions after insert on public.stories
for each row execute function public.notify_story_mentions();

revoke all on function public.notify_content_mentions(text, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.notify_post_mentions() from public, anon, authenticated;
revoke all on function public.notify_comment_mentions() from public, anon, authenticated;
revoke all on function public.notify_story_mentions() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
