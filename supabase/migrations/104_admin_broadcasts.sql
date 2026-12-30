-- Admin custom notifications. Reuses public.notifications (bell, RLS, realtime).
begin;

create table if not exists public.admin_broadcasts (
  id uuid primary key default gen_random_uuid(),
  client_request_id uuid not null unique,          -- a double click cannot create two broadcasts
  title text not null check (char_length(title) between 1 and 140),
  message text not null check (char_length(message) between 1 and 500),
  type text not null check (type in ('general','important','feature','maintenance','promotion','community','custom')),
  image_url text not null default '' check (image_url = '' or image_url ~ '^https://'),
  action_label text not null default '' check (char_length(action_label) <= 40),
  action_url text not null default '' check (action_url = '' or action_url ~ '^(https://|/($|[^/]))'),
  audience text not null check (audience in ('all','selected','group')),
  audience_group text not null default '',
  status text not null default 'queued' check (status in ('queued','sending','completed','partial','failed')),
  total_targeted int not null default 0,
  delivered int not null default 0,
  failed int not null default 0,
  push_sent int not null default 0,
  push_failed int not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  archived_at timestamptz
);
create index if not exists admin_broadcasts_created_idx on public.admin_broadcasts(created_at desc);

create table if not exists public.broadcast_recipients (
  broadcast_id uuid not null references public.admin_broadcasts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','delivered','failed')),
  error text not null default '',
  read_at timestamptz,
  primary key (broadcast_id, user_id)
);
create index if not exists broadcast_recipients_status_idx on public.broadcast_recipients(broadcast_id, status);

alter table public.admin_broadcasts enable row level security;
alter table public.broadcast_recipients enable row level security;
revoke all on public.admin_broadcasts, public.broadcast_recipients from public, anon, authenticated;
grant all on public.admin_broadcasts, public.broadcast_recipients to service_role;

alter table public.notifications
  add column if not exists broadcast_id uuid references public.admin_broadcasts(id) on delete cascade,
  add column if not exists image_url text not null default '',
  add column if not exists action_label text not null default '',
  add column if not exists action_url text not null default '';
create unique index if not exists notifications_broadcast_once on public.notifications(broadcast_id, user_id) where broadcast_id is not null;

do $$
declare existing text;
begin
  select pg_get_expr(conbin, conrelid) into existing from pg_constraint
  where conrelid = 'public.notifications'::regclass and conname = 'notifications_kind_check';
  if existing is not null and position('announcement' in existing) = 0 then
    alter table public.notifications drop constraint notifications_kind_check;
    execute format('alter table public.notifications add constraint notifications_kind_check check ((%s) or kind = %L)', existing, 'announcement');
  end if;
end $$;

create or replace function public.track_broadcast_read() returns trigger
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  if new.broadcast_id is not null and new.is_read and not old.is_read then
    update public.broadcast_recipients set read_at = now()
      where broadcast_id = new.broadcast_id and user_id = new.user_id and read_at is null;
  end if;
  return new;
end $$;
drop trigger if exists notifications_broadcast_read on public.notifications;
create trigger notifications_broadcast_read after update of is_read on public.notifications
  for each row execute function public.track_broadcast_read();

create or replace function public.require_admin() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Administrator permission required' using errcode = '42501'; end if;
end $$;
revoke all on function public.require_admin() from public, anon, authenticated;

create or replace function public.broadcast_audience(p_audience text, p_group text, p_ids uuid[])
returns setof uuid language sql stable security definer set search_path = public, auth, pg_temp set row_security = off as $$
  select p.id from public.profiles p where p.account_status = 'active' and case
    when p_audience = 'all' then true
    when p_audience = 'selected' then p.id = any(coalesce(p_ids, '{}'))
    when p_audience = 'group' and p_group = 'verified' then coalesce(p.verification_badge, '') <> ''
    when p_audience = 'group' and p_group = 'business' then exists(select 1 from public.business_accounts b where b.user_id = p.id and b.status = 'approved')
    when p_audience = 'group' and p_group = 'sellers' then exists(select 1 from public.products x where x.owner = p.id)
    when p_audience = 'group' and p_group = 'new' then p.created_at > now() - interval '7 days'
    when p_audience = 'group' and p_group = 'active' then exists(select 1 from auth.users u where u.id = p.id and u.last_sign_in_at > now() - interval '30 days')
    else false end;
$$;
revoke all on function public.broadcast_audience(text, text, uuid[]) from public, anon, authenticated;

create or replace function public.admin_audience_count(p_audience text, p_group text default '', p_ids uuid[] default '{}')
returns int language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.require_admin();
  return (select count(*) from public.broadcast_audience(p_audience, p_group, p_ids));
end $$;

create or replace function public.admin_create_broadcast(
  p_request_id uuid, p_title text, p_message text, p_type text, p_image_url text, p_action_label text,
  p_action_url text, p_audience text, p_group text default '', p_ids uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare bid uuid; total int;
begin
  perform public.require_admin();
  insert into public.admin_broadcasts(client_request_id, title, message, type, image_url, action_label, action_url, audience, audience_group, created_by)
    values (p_request_id, btrim(p_title), btrim(p_message), p_type, btrim(coalesce(p_image_url,'')), btrim(coalesce(p_action_label,'')),
      btrim(coalesce(p_action_url,'')), p_audience, coalesce(p_group,''), auth.uid())
    on conflict (client_request_id) do nothing returning id into bid;
  if bid is null then
    return (select id from public.admin_broadcasts where client_request_id = p_request_id);
  end if;
  insert into public.broadcast_recipients(broadcast_id, user_id)
    select bid, u from public.broadcast_audience(p_audience, p_group, p_ids) u;
  get diagnostics total = row_count;
  if total = 0 then raise exception 'No eligible users in this audience'; end if;
  update public.admin_broadcasts set total_targeted = total where id = bid;
  insert into public.admin_logs(admin_id, action, target_type, target_id, details)
    values (auth.uid(), 'broadcast_created', 'broadcast', bid::text, jsonb_build_object('title', p_title, 'targeted', total));
  return bid;
end $$;

-- One batch. Safe to call from several places at once; each recipient is delivered once.
create or replace function public.deliver_broadcast_batch(p_id uuid, p_size int default 500)
returns jsonb language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare b public.admin_broadcasts; r record; pending int; ok int; bad int;
begin
  select * into b from public.admin_broadcasts where id = p_id for update;
  if not found then raise exception 'Broadcast not found'; end if;
  for r in select user_id from public.broadcast_recipients where broadcast_id = p_id and status = 'pending'
           limit greatest(1, least(p_size, 2000)) for update skip locked loop
    begin
      insert into public.notifications(user_id, actor_id, kind, title, body, target_type, target_id, broadcast_id, image_url, action_label, action_url)
        values (r.user_id, null, 'announcement', b.title, b.message, 'announcement', b.id::text, b.id, b.image_url, b.action_label, b.action_url)
        on conflict (broadcast_id, user_id) where broadcast_id is not null do nothing;
      update public.broadcast_recipients set status = 'delivered' where broadcast_id = p_id and user_id = r.user_id;
    exception when others then
      update public.broadcast_recipients set status = 'failed', error = left(sqlerrm, 300) where broadcast_id = p_id and user_id = r.user_id;
    end;
  end loop;
  select count(*) filter (where status = 'pending'), count(*) filter (where status = 'delivered'), count(*) filter (where status = 'failed')
    into pending, ok, bad from public.broadcast_recipients where broadcast_id = p_id;
  update public.admin_broadcasts set delivered = ok, failed = bad,
    status = case when pending > 0 then 'sending' when bad = 0 then 'completed' when ok = 0 then 'failed' else 'partial' end,
    completed_at = case when pending = 0 then coalesce(completed_at, now()) end
    where id = p_id;
  return jsonb_build_object('pending', pending, 'delivered', ok, 'failed', bad, 'total', b.total_targeted);
end $$;
revoke all on function public.deliver_broadcast_batch(uuid, int) from public, anon, authenticated;

create or replace function public.admin_process_broadcast(p_id uuid, p_size int default 500)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.require_admin();
  return public.deliver_broadcast_batch(p_id, p_size);
end $$;

create or replace function public.process_pending_broadcasts() returns void
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare b record;
begin
  for b in select id from public.admin_broadcasts where status in ('queued','sending') order by created_at limit 5 loop
    perform public.deliver_broadcast_batch(b.id, 1000);
  end loop;
end $$;
revoke all on function public.process_pending_broadcasts() from public, anon, authenticated;

create or replace function public.admin_retry_broadcast(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  perform public.require_admin();
  update public.broadcast_recipients set status = 'pending', error = '' where broadcast_id = p_id and status = 'failed';
  if found then update public.admin_broadcasts set status = 'sending', completed_at = null where id = p_id; end if;
end $$;

create or replace function public.admin_list_broadcasts(
  p_search text default '', p_type text default '', p_status text default '', p_archived boolean default false,
  p_limit int default 10, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp set row_security = off as $$
declare result jsonb;
begin
  perform public.require_admin();
  with f as (
    select b.*, coalesce(p.name, 'Admin') as created_by_name,
      (select count(*) from public.broadcast_recipients r where r.broadcast_id = b.id and r.read_at is not null) as read_count
    from public.admin_broadcasts b left join public.profiles p on p.id = b.created_by
    where (b.archived_at is not null) = p_archived
      and (p_type = '' or b.type = p_type) and (p_status = '' or b.status = p_status)
      and (btrim(p_search) = '' or position(lower(btrim(p_search)) in lower(b.title || ' ' || b.message)) > 0)
  )
  select jsonb_build_object('total', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(x order by x.created_at desc) from
      (select * from f order by created_at desc limit greatest(1, least(p_limit, 100)) offset greatest(0, p_offset)) x), '[]'))
  into result;
  return result;
end $$;

create or replace function public.admin_archive_broadcast(p_id uuid, p_archive boolean) returns void
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  perform public.require_admin();
  update public.admin_broadcasts set archived_at = case when p_archive then now() end where id = p_id;
end $$;

-- Deleting also removes the announcement from every user's notification center.
create or replace function public.admin_delete_broadcast(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  perform public.require_admin();
  delete from public.admin_broadcasts where id = p_id;
  insert into public.admin_logs(admin_id, action, target_type, target_id) values (auth.uid(), 'broadcast_deleted', 'broadcast', p_id::text);
end $$;

-- Push: pairs not yet attempted. Only the Edge Function (service role) can call this.
create or replace function public.broadcast_push_targets(p_id uuid, p_limit int default 200)
returns table(notification_id uuid, subscription_id uuid, endpoint text, p256dh text, auth_key text)
language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select n.id, s.id, s.endpoint, s.p256dh, s.auth
  from public.notifications n join public.push_subscriptions s on s.user_id = n.user_id
  where n.broadcast_id = p_id and not exists (
    select 1 from public.push_notification_deliveries d where d.notification_id = n.id and d.subscription_id = s.id)
  limit p_limit;
$$;
create or replace function public.add_broadcast_push(p_id uuid, p_sent int, p_failed int) returns void
language sql security definer set search_path = public, pg_temp set row_security = off as $$
  update public.admin_broadcasts set push_sent = push_sent + p_sent, push_failed = push_failed + p_failed where id = p_id;
$$;
revoke all on function public.broadcast_push_targets(uuid, int), public.add_broadcast_push(uuid, int, int) from public, anon, authenticated;
grant execute on function public.broadcast_push_targets(uuid, int), public.add_broadcast_push(uuid, int, int) to service_role;

do $$ declare f text; begin
  foreach f in array array[
    'admin_audience_count(text,text,uuid[])', 'admin_create_broadcast(uuid,text,text,text,text,text,text,text,text,uuid[])',
    'admin_process_broadcast(uuid,int)', 'admin_retry_broadcast(uuid)', 'admin_list_broadcasts(text,text,text,boolean,int,int)',
    'admin_archive_broadcast(uuid,boolean)', 'admin_delete_broadcast(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Background worker: finishes a broadcast even if the admin closes the tab.
do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('trelqo-broadcasts', '* * * * *', 'select public.process_pending_broadcasts()');
exception when others then
  raise notice 'pg_cron is not available (%). Enable it under Database > Extensions and re-run this file.', sqlerrm;
end $$;

notify pgrst, 'reload schema';
commit;
