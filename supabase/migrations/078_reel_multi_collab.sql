-- Run after 077
begin;
alter table public.post_collaborators drop constraint post_collaborators_pkey, add primary key (post_id, user_id);
alter table public.post_collaborators drop constraint post_collaborators_status_check,
  add constraint post_collaborators_status_check check (status in ('pending','accepted','rejected'));
create index if not exists post_collaborators_user_idx on public.post_collaborators (user_id, status);

create or replace function public.limit_collaborators() returns trigger
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  perform 1 from public.posts where id = new.post_id for update;
  if (select count(*) from public.post_collaborators where post_id = new.post_id and status <> 'rejected') >= 3 then
    raise exception 'You can invite at most 3 collaborators';
  end if;
  return new;
end $$;
drop trigger if exists collab_limit on public.post_collaborators;
create trigger collab_limit before insert on public.post_collaborators for each row execute function public.limit_collaborators();

create or replace function public.is_collaborator(target uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select exists (select 1 from public.post_collaborators where post_id = target and user_id = auth.uid() and status <> 'rejected');
$$;

drop policy if exists "collab read" on public.post_collaborators;
create policy "collab read" on public.post_collaborators for select to authenticated using (
  user_id = auth.uid()
  or exists (select 1 from public.posts p where p.id = post_id and p.owner = auth.uid())
  or (status = 'accepted' and public.can_view_post(post_id)));
drop policy if exists "collab accept" on public.post_collaborators;
create policy "collab accept" on public.post_collaborators for update to authenticated
  using (user_id = auth.uid() and status = 'pending')
  with check (user_id = auth.uid() and status in ('accepted','rejected'));

drop policy if exists "Collaborators view post" on public.posts;
create policy "Collaborators view post" on public.posts for select to authenticated using (public.is_collaborator(id));
drop policy if exists "Collaborators view likes" on public.post_likes;
create policy "Collaborators view likes" on public.post_likes for select to authenticated using (public.is_collaborator(post_id));
drop policy if exists "Collaborators view comments" on public.post_comments;
create policy "Collaborators view comments" on public.post_comments for select to authenticated using (public.is_collaborator(post_id));

create or replace function public.notify_collab() returns trigger
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare author uuid; invited boolean := tg_op = 'INSERT';
begin
  if not invited and new.status = old.status then return new; end if;
  select owner into author from public.posts where id = new.post_id;
  insert into public.notifications (user_id, actor_id, kind, title, body, target_type, target_id)
  values (case when invited then new.user_id else author end, case when invited then author else new.user_id end, 'system',
    case when invited then 'Collab invite' when new.status = 'accepted' then 'Collab accepted' else 'Collab rejected' end,
    case when invited then 'You were invited to collaborate on a post.'
      when new.status = 'accepted' then 'Your collab invite was accepted.' else 'Your collab invite was rejected.' end,
    'post', new.post_id::text);
  return new;
end $$;

-- the owner is already notified by migration 044; this covers accepted co-authors only
create or replace function public.notify_coauthors() returns trigger
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare actor uuid; word text;
begin
  if tg_table_name = 'post_likes' then actor := new.user_id; word := 'liked';
  else actor := new.owner; word := 'commented on'; end if;
  insert into public.notifications (user_id, actor_id, kind, title, body, target_type, target_id)
  select c.user_id, actor, 'system', 'Collab post activity', 'Someone ' || word || ' your collab post.', 'post', new.post_id::text
  from public.post_collaborators c where c.post_id = new.post_id and c.status = 'accepted' and c.user_id <> actor;
  return new;
end $$;
drop trigger if exists likes_notify_coauthors on public.post_likes;
create trigger likes_notify_coauthors after insert on public.post_likes for each row execute function public.notify_coauthors();
drop trigger if exists comments_notify_coauthors on public.post_comments;
create trigger comments_notify_coauthors after insert on public.post_comments for each row execute function public.notify_coauthors();
notify pgrst, 'reload schema';
commit;
