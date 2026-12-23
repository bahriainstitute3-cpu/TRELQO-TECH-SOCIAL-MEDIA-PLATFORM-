-- Fix start_conversation's PL/pgSQL variable/column name collision.
-- Safe to run on an existing database after platform.sql.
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
    select l.owner into listing_owner from public.listings l where l.id = about_listing;
    if listing_owner is distinct from other_user then
      raise exception 'The listing does not belong to that user';
    end if;
  end if;

  select p.message_privacy into target_privacy from public.profiles p where p.id = other_user;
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

  select c.id into v_conversation_id
  from public.conversations c
  where c.is_group = false
    and c.user_a = least(current_user_id, other_user)
    and c.user_b = greatest(current_user_id, other_user)
    and c.listing_id is not distinct from about_listing;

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
