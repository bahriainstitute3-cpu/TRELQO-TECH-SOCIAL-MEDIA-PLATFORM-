begin;
alter table public.posts add column if not exists pinned_at timestamptz;
alter table public.post_comments add column if not exists pinned_at timestamptz, add column if not exists updated_at timestamptz;
create unique index if not exists one_pinned_comment on public.post_comments(post_id) where pinned_at is not null;
create index if not exists posts_pinned_idx on public.posts(owner, pinned_at desc) where pinned_at is not null;
create index if not exists post_comments_thread_idx on public.post_comments(post_id, parent_id, created_at);

-- pinned_at changes only through the two functions below
create or replace function public.guard_pins() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.pin', true), '') <> '1' then
    if tg_op = 'INSERT' then new.pinned_at := null;
    elsif new.pinned_at is distinct from old.pinned_at then raise exception 'Use the pin action';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists posts_pin_guard on public.posts;
create trigger posts_pin_guard before insert or update on public.posts for each row execute function public.guard_pins();
drop trigger if exists comments_pin_guard on public.post_comments;
create trigger comments_pin_guard before insert or update on public.post_comments for each row execute function public.guard_pins();

create or replace function public.comment_rules() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare parent record;
begin
  if tg_op = 'INSERT' and new.parent_id is not null then
    select id, parent_id, post_id into parent from public.post_comments where id = new.parent_id;
    if parent.post_id is distinct from new.post_id then raise exception 'Reply must belong to the same post'; end if;
    new.parent_id := coalesce(parent.parent_id, parent.id);
  elsif tg_op = 'UPDATE' and new.content is distinct from old.content then
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists comment_rules on public.post_comments;
create trigger comment_rules before insert or update on public.post_comments for each row execute function public.comment_rules();

create or replace function public.set_post_pin(p_post uuid, p_pinned boolean) returns void
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare target uuid;
begin
  select owner into target from public.posts where id = p_post;
  if target is null or not public.is_active_user() or not (target = auth.uid() or (public.is_admin() and not p_pinned)) then
    raise exception 'You cannot change this pin';
  end if;
  perform pg_advisory_xact_lock(hashtext(target::text));
  if p_pinned and (select count(*) from public.posts where owner = target and pinned_at is not null and id <> p_post) >= 3 then
    raise exception 'You can pin up to 3 posts. Unpin one first.';
  end if;
  perform set_config('app.pin', '1', true);
  update public.posts set pinned_at = case when p_pinned then now() end where id = p_post;
  perform set_config('app.pin', '0', true);
end $$;

create or replace function public.set_comment_pin(p_comment uuid, p_pinned boolean) returns void
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare post uuid; post_owner uuid;
begin
  select c.post_id, p.owner into post, post_owner from public.post_comments c join public.posts p on p.id = c.post_id
  where c.id = p_comment and c.parent_id is null;
  if post is null or not public.is_active_user() or not (post_owner = auth.uid() or (public.is_admin() and not p_pinned)) then
    raise exception 'You cannot change this pin';
  end if;
  perform pg_advisory_xact_lock(hashtext(post::text));
  perform set_config('app.pin', '1', true);
  if p_pinned then update public.post_comments set pinned_at = null where post_id = post and pinned_at is not null; end if;
  update public.post_comments set pinned_at = case when p_pinned then now() end where id = p_comment;
  perform set_config('app.pin', '0', true);
end $$;
revoke all on function public.set_post_pin(uuid, boolean), public.set_comment_pin(uuid, boolean) from public, anon;
grant execute on function public.set_post_pin(uuid, boolean), public.set_comment_pin(uuid, boolean) to authenticated;

grant delete on public.post_comments, public.posts to authenticated;
drop policy if exists "Post owners and admins delete comments" on public.post_comments;
create policy "Post owners and admins delete comments" on public.post_comments for delete to authenticated
  using (public.is_admin() or exists (select 1 from public.posts p where p.id = post_id and p.owner = auth.uid()));
drop policy if exists "Admins delete posts" on public.posts;
create policy "Admins delete posts" on public.posts for delete to authenticated using (public.is_admin());

do $$ declare t text; begin
  foreach t in array array['post_comments', 'post_comment_likes'] loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
      and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
notify pgrst, 'reload schema';
commit;
