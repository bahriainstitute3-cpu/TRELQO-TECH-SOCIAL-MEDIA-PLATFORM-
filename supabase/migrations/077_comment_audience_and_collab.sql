begin;
alter table public.posts add column if not exists comment_audience text not null default 'everyone'
  check (comment_audience in ('everyone','followers'));
alter table public.post_drafts add column if not exists comment_audience text not null default 'everyone';

create or replace function public.can_comment_on(target uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select exists (select 1 from public.posts p where p.id = target and (p.owner = auth.uid() or (
    p.allow_comments and (p.comment_audience = 'everyone' or exists (
      select 1 from public.follows f where f.follower = auth.uid() and f.followed = p.owner)))));
$$;
drop policy if exists "Comment audience" on public.post_comments;
create policy "Comment audience" on public.post_comments as restrictive
  for insert to authenticated with check (public.can_comment_on(post_id));

create table if not exists public.post_collaborators (
  post_id uuid primary key references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted'))
);
alter table public.post_collaborators enable row level security;
revoke all on public.post_collaborators from public, anon, authenticated;
grant select, delete on public.post_collaborators to authenticated;
grant insert (post_id, user_id), update (status) on public.post_collaborators to authenticated;

create policy "collab read" on public.post_collaborators for select to authenticated
  using (user_id = auth.uid() or public.can_view_post(post_id));
create policy "collab invite" on public.post_collaborators for insert to authenticated
  with check (user_id <> auth.uid()
    and exists (select 1 from public.posts p where p.id = post_id and p.owner = auth.uid())
    and not exists (select 1 from public.blocked_users b where
      (b.user_id = auth.uid() and b.blocked_user_id = post_collaborators.user_id) or
      (b.blocked_user_id = auth.uid() and b.user_id = post_collaborators.user_id)));
create policy "collab accept" on public.post_collaborators for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and status = 'accepted');
create policy "collab remove" on public.post_collaborators for delete to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.posts p where p.id = post_id and p.owner = auth.uid()));

create or replace function public.notify_collab() returns trigger
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare author uuid; invited boolean := tg_op = 'INSERT';
begin
  select owner into author from public.posts where id = new.post_id;
  insert into public.notifications (user_id, actor_id, kind, title, body, target_type, target_id)
  values (case when invited then new.user_id else author end, case when invited then author else new.user_id end,
    'system', case when invited then 'Collab invite' else 'Collab accepted' end,
    case when invited then 'You were invited to collaborate on a post.' else 'Your collab invite was accepted.' end,
    'post', new.post_id::text);
  return new;
end $$;
drop trigger if exists collab_notify on public.post_collaborators;
create trigger collab_notify after insert or update of status on public.post_collaborators
  for each row execute function public.notify_collab();
notify pgrst, 'reload schema';
commit;
