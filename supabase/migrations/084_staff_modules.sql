begin;

create or replace function public.has_permission(perm text)
returns boolean language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select public.is_admin() or (public.is_active_user() and exists (
    select 1 from public.staff_roles s where s.user_id = auth.uid() and (
      (s.role = 'admin' and perm in ('approvals','reports','support','logs','content','analytics','notify'))
      or (s.role = 'moderator' and perm in ('reports','content'))
      or (s.role = 'support_manager' and perm = 'support'))));
$$;
create or replace function public.my_permissions()
returns text[] language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(p), '{}') from unnest(array['approvals','reports','support','logs','content','analytics','notify']) p where public.has_permission(p);
$$;

create or replace function public.staff_analytics()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp set row_security = off as $$
begin
  if not public.has_permission('analytics') then raise exception 'Permission denied' using errcode = '42501'; end if;
  return jsonb_build_object(
    'totals', jsonb_build_object(
      'Users', (select count(*) from public.profiles), 'Posts and reels', (select count(*) from public.posts),
      'Stories', (select count(*) from public.stories), 'Products', (select count(*) from public.products),
      'Services', (select count(*) from public.services_catalog), 'Jobs', (select count(*) from public.jobs),
      'Orders', (select count(*) from public.orders), 'Open reports', (select count(*) from public.reports where status = 'open')),
    'days', (select jsonb_agg(jsonb_build_object('day', d::date,
      'users', (select count(*) from public.profiles where created_at >= d and created_at < d + interval '1 day'),
      'posts', (select count(*) from public.posts where created_at >= d and created_at < d + interval '1 day')) order by d)
      from generate_series(current_date - 13, current_date, interval '1 day') d));
end; $$;

create or replace function public.staff_stories()
returns setof public.stories language plpgsql stable security definer set search_path = public, pg_temp set row_security = off as $$
begin
  if not public.has_permission('content') then raise exception 'Permission denied' using errcode = '42501'; end if;
  return query select * from public.stories order by created_at desc limit 100;
end; $$;

create or replace function public.staff_delete_story(story uuid)
returns void language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  if not public.has_permission('content') then raise exception 'Permission denied' using errcode = '42501'; end if;
  delete from public.stories where id = story;
  if not found then raise exception 'Story not found'; end if;
  insert into public.admin_logs(admin_id, action, target_type, target_id, details) values (auth.uid(), 'delete_story', 'story', story::text, '{}');
end; $$;

create or replace function public.staff_broadcast(title text, body text)
returns integer language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare sent integer;
begin
  if not public.has_permission('notify') then raise exception 'Permission denied' using errcode = '42501'; end if;
  if char_length(btrim(title)) not between 1 and 140 or char_length(body) > 500 then raise exception 'Title (1-140) or message (max 500) is invalid'; end if;
  insert into public.notifications(user_id, actor_id, kind, title, body)
  select id, auth.uid(), 'system', btrim(staff_broadcast.title), staff_broadcast.body from public.profiles where account_status = 'active';
  get diagnostics sent = row_count;
  insert into public.admin_logs(admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'broadcast', 'notification', 'all', jsonb_build_object('title', title, 'sent', sent));
  return sent;
end; $$;

create or replace function public.staff_config(config_key text default null, config_value text default null)
returns setof public.platform_config language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  if not public.is_admin() then raise exception 'Super Admin only' using errcode = '42501'; end if;
  if config_key is not null then
    if config_key = 'founder_user_id' then raise exception 'This setting is protected'; end if;
    update public.platform_config set value = config_value, updated_at = now() where key = config_key;
    insert into public.admin_logs(admin_id, action, target_type, target_id, details) values (auth.uid(), 'update_config', 'config', config_key, '{}');
  end if;
  return query select * from public.platform_config where key <> 'founder_user_id' order by key;
end; $$;

create or replace function public.send_support_message(target_ticket uuid, body text, internal_note boolean default false)
returns uuid language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare created_id uuid; owner_id uuid; staff boolean := public.has_permission('support');
begin
  if auth.uid() is null or char_length(btrim(body)) not between 1 and 20000 then raise exception 'Message is required'; end if;
  select user_id into owner_id from public.support_tickets where id = target_ticket;
  if owner_id is null or (owner_id <> auth.uid() and not staff) then raise exception 'Ticket access denied'; end if;
  if internal_note and not staff then raise exception 'Staff access required'; end if;
  insert into public.support_messages(ticket_id, sender_id, message, is_internal) values (target_ticket, auth.uid(), btrim(body), internal_note) returning id into created_id;
  if not internal_note then
    update public.support_tickets set updated_at = now(), status = case when owner_id <> auth.uid() then 'waiting_user' else 'in_progress' end where id = target_ticket;
  end if;
  return created_id;
end; $$;
drop policy if exists staff_messages_read on public.support_messages;
create policy staff_messages_read on public.support_messages for select to authenticated using (public.has_permission('support'));

drop policy if exists admin_media_read on storage.objects;
create policy admin_media_read on storage.objects for select to authenticated
  using (bucket_id in ('trelqo-media','avatars','posts','videos') and public.has_permission('content'));

revoke all on function public.staff_analytics(), public.staff_stories(), public.staff_delete_story(uuid), public.staff_broadcast(text,text), public.staff_config(text,text) from public, anon;
grant execute on function public.staff_analytics(), public.staff_stories(), public.staff_delete_story(uuid), public.staff_broadcast(text,text), public.staff_config(text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
