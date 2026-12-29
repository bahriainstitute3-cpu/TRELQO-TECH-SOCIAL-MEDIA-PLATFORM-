begin;

create or replace function public.admin_get_person(target_user uuid)
returns table(id uuid, name text, username text, email text, avatar_url text, bio text, city text, role text, account_status text, is_private boolean, is_blocked boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = public, auth, pg_temp set row_security = off as $$
begin
  if not public.is_admin() then raise exception 'Admin access required' using errcode = '42501'; end if;
  return query select p.id, p.name::text, p.username::text, u.email::text, p.avatar_url::text, p.bio::text, p.city::text, p.role::text,
    p.account_status::text, p.is_private, coalesce(u.banned_until > now(), false), p.created_at
  from public.profiles p join auth.users u on u.id = p.id where p.id = target_user;
end; $$;

create or replace function public.admin_get_user_posts(target_user uuid)
returns setof public.posts
language plpgsql stable security definer set search_path = public, pg_temp set row_security = off as $$
begin
  if not public.is_admin() then raise exception 'Admin access required' using errcode = '42501'; end if;
  return query select * from public.posts where owner = target_user order by created_at desc limit 200;
end; $$;

create or replace function public.admin_set_user_access(target_user uuid, action text, reason text default '')
returns void
language plpgsql security definer set search_path = public, auth, pg_temp set row_security = off as $$
begin
  if not public.is_admin() then raise exception 'Admin access required' using errcode = '42501'; end if;
  if action not in ('suspend', 'block', 'restore') then raise exception 'Invalid action'; end if;
  if target_user = auth.uid() then raise exception 'You cannot change your own admin account'; end if;
  update public.profiles set account_status = case when action = 'restore' then 'active' else 'suspended' end, updated_at = now() where id = target_user;
  if not found then raise exception 'User not found'; end if;
  if action = 'block' then
    update auth.users set banned_until = now() + interval '100 years' where id = target_user;
  elsif action = 'restore' then
    update auth.users set banned_until = null where id = target_user;
  end if;
  if action <> 'restore' then
    delete from auth.sessions where user_id = target_user;
  end if;
  insert into public.admin_logs (admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'user_' || action, 'user', target_user::text, jsonb_build_object('reason', left(coalesce(reason, ''), 300)));
end; $$;

-- Returns the media links of the deleted post that no other post uses.
create or replace function public.admin_delete_post(target_post uuid)
returns text[]
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare links text[]; unused text[];
begin
  if not public.is_admin() then raise exception 'Admin access required' using errcode = '42501'; end if;
  select array_remove(coalesce(media_urls, '{}') || media_url || thumbnail_url, null) into links from public.posts where id = target_post;
  delete from public.posts where id = target_post;
  if not found then raise exception 'Post not found. It may already be deleted.'; end if;
  select coalesce(array_agg(distinct l), '{}') into unused from unnest(links) l
  where not exists (select 1 from public.posts p where p.media_url = l or p.thumbnail_url = l or l = any(p.media_urls));
  insert into public.admin_logs (admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'delete_post', 'post', target_post::text, '{}'::jsonb);
  return unused;
end; $$;

create or replace function public.my_account_state()
returns text
language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select account_status::text from public.profiles where id = auth.uid();
$$;

revoke all on function public.admin_get_person(uuid), public.admin_get_user_posts(uuid), public.admin_set_user_access(uuid, text, text), public.admin_delete_post(uuid), public.my_account_state() from public, anon;
grant execute on function public.admin_get_person(uuid), public.admin_get_user_posts(uuid), public.admin_set_user_access(uuid, text, text), public.admin_delete_post(uuid), public.my_account_state() to authenticated;

drop policy if exists admin_media_read on storage.objects;
create policy admin_media_read on storage.objects for select to authenticated
  using (bucket_id in ('trelqo-media', 'avatars', 'posts', 'videos') and public.is_admin());
drop policy if exists admin_media_delete on storage.objects;
create policy admin_media_delete on storage.objects for delete to authenticated
  using (bucket_id in ('trelqo-media', 'posts', 'videos') and public.is_admin());

notify pgrst, 'reload schema';
commit;
