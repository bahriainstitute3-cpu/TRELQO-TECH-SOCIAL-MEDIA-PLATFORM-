begin;

-- Transactional group creation and owner/admin membership controls.
create or replace function public.create_group_conversation(member_ids uuid[], group_title text)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp set row_security = off
as $$
declare
  actor uuid := auth.uid();
  conversation_id uuid;
  member_id uuid;
begin
  if actor is null or not public.is_active_user() then raise exception 'An active account is required'; end if;
  if length(trim(coalesce(group_title, ''))) not between 1 and 80 then raise exception 'Group name must be 1 to 80 characters'; end if;
  if coalesce(cardinality(member_ids), 0) < 1 or cardinality(member_ids) > 49 then raise exception 'Choose between 1 and 49 other members'; end if;
  if actor = any(member_ids) or cardinality(member_ids) <> (select count(distinct x) from unnest(member_ids) x) then raise exception 'Group member selection is invalid'; end if;
  if exists (select 1 from unnest(member_ids) x left join public.profiles p on p.id = x where p.id is null or p.account_status <> 'active') then raise exception 'A selected account is unavailable'; end if;
  if exists (select 1 from unnest(member_ids) x join public.blocked_users b on (b.user_id = actor and b.blocked_user_id = x) or (b.user_id = x and b.blocked_user_id = actor)) then raise exception 'A selected account is unavailable'; end if;
  -- The legacy table has a user_a < user_b pair constraint even for groups.
  -- Keep deterministic distinct placeholders; group membership is authoritative.
  select p.id into member_id from public.profiles p where p.id <> actor and p.account_status = 'active'
    and not exists (select 1 from public.blocked_users b where (b.user_id = actor and b.blocked_user_id = p.id) or (b.user_id = p.id and b.blocked_user_id = actor))
  order by p.id limit 1;
  if member_id is null then raise exception 'An eligible member is required to create a group'; end if;
  insert into public.conversations (user_a, user_b, is_group, title, created_by)
  values (least(actor, member_id), greatest(actor, member_id), true, trim(group_title), actor) returning id into conversation_id;
  insert into public.conversation_members (conversation_id, user_id, role, status, inbox_category)
  values (conversation_id, actor, 'admin', 'accepted', 'primary');
  foreach member_id in array member_ids loop
    insert into public.conversation_members (conversation_id, user_id, role, status, inbox_category)
    values (conversation_id, member_id, 'member', 'accepted', 'primary');
  end loop;
  return conversation_id;
end;
$$;

revoke all on function public.create_group_conversation(uuid[], text) from public, anon;
grant execute on function public.create_group_conversation(uuid[], text) to authenticated;
notify pgrst, 'reload schema';
commit;
