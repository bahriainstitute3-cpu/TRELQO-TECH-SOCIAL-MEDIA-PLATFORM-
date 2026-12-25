-- One-time Super Admin credential setup with DB-enforced, session-bound access.
create table if not exists public.super_admin_credentials (
  singleton_key boolean primary key default true check (singleton_key),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  admin_username text not null,
  password_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint super_admin_username_shape check (admin_username ~ '^[a-zA-Z][a-zA-Z0-9_.-]{2,31}$')
);

create unique index if not exists super_admin_username_lower_idx
  on public.super_admin_credentials (lower(admin_username));

create table if not exists public.super_admin_sessions (
  user_id uuid not null references auth.users(id) on delete cascade,
  auth_session_id uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (user_id, auth_session_id)
);

create index if not exists super_admin_sessions_expiry_idx
  on public.super_admin_sessions (expires_at);

create table if not exists public.super_admin_auth_events (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  auth_session_id uuid,
  event_type text not null check (event_type in ('setup', 'login_success', 'login_failed', 'rate_limited', 'credential_recovery', 'logout')),
  occurred_at timestamptz not null default now()
);

create index if not exists super_admin_auth_events_user_time_idx
  on public.super_admin_auth_events (user_id, occurred_at desc);

alter table public.super_admin_credentials enable row level security;
alter table public.super_admin_sessions enable row level security;
alter table public.super_admin_auth_events enable row level security;
revoke all on public.super_admin_credentials, public.super_admin_sessions, public.super_admin_auth_events from public, anon, authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
set row_security = off
as $$
  select auth.uid() is not null
    and lower(coalesce(auth.jwt() ->> 'email', '')) = 'trelqotechcontact@gmail.com'
    and coalesce((auth.jwt() ->> 'session_id')::uuid, null) is not null
    and exists (
      select 1
      from public.super_admin_credentials c
      join auth.users u on u.id = c.user_id
      join public.super_admin_sessions s on s.user_id = c.user_id
      where c.singleton_key
        and c.user_id = auth.uid()
        and lower(u.email) = 'trelqotechcontact@gmail.com'
        and u.email_confirmed_at is not null
        and s.auth_session_id = (auth.jwt() ->> 'session_id')::uuid
        and s.expires_at > now()
    );
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

create or replace function public.super_admin_setup_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
set row_security = off
as $$
declare
  v_authorized boolean := false;
  v_username text;
begin
  if auth.uid() is null then
    return jsonb_build_object('authorized', false, 'is_setup', false, 'username', null);
  end if;
  select lower(u.email) = 'trelqotechcontact@gmail.com' and u.email_confirmed_at is not null
    into v_authorized from auth.users u where u.id = auth.uid();
  if coalesce(v_authorized, false) then
    select c.admin_username into v_username from public.super_admin_credentials c
    where c.singleton_key and c.user_id = auth.uid();
  end if;
  return jsonb_build_object('authorized', coalesce(v_authorized, false), 'is_setup', v_username is not null, 'username', v_username);
end;
$$;

create or replace function public.setup_super_admin(p_username text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
set row_security = off
as $$
declare
  v_email text;
  v_confirmed_at timestamptz;
  v_session_id uuid;
  v_inserted_user uuid;
  v_username text := lower(trim(coalesce(p_username, '')));
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'message', 'Sign in to your authorized TRELQO account first.'); end if;
  select u.email, u.email_confirmed_at into v_email, v_confirmed_at from auth.users u where u.id = auth.uid();
  if lower(coalesce(v_email, '')) <> 'trelqotechcontact@gmail.com' or v_confirmed_at is null then
    return jsonb_build_object('ok', false, 'message', 'This account is not eligible for Super Admin setup.');
  end if;
  if v_username !~ '^[a-zA-Z][a-zA-Z0-9_.-]{2,31}$' then
    return jsonb_build_object('ok', false, 'message', 'Use 3–32 letters, numbers, dots, underscores, or hyphens. Start with a letter.');
  end if;
  if p_password is null or char_length(p_password) < 12 or p_password !~ '[A-Z]' or p_password !~ '[a-z]' or p_password !~ '[0-9]' or p_password !~ '[^A-Za-z0-9]' then
    return jsonb_build_object('ok', false, 'message', 'Use at least 12 characters with uppercase, lowercase, a number, and a symbol.');
  end if;
  v_session_id := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  if v_session_id is null then return jsonb_build_object('ok', false, 'message', 'Refresh your TRELQO sign-in and try again.'); end if;

  insert into public.super_admin_credentials (singleton_key, user_id, admin_username, password_hash)
  values (true, auth.uid(), v_username, public.crypt(p_password, public.gen_salt('bf', 12)))
  on conflict (singleton_key) do nothing
  returning user_id into v_inserted_user;
  if v_inserted_user is null then
    return jsonb_build_object('ok', false, 'message', 'Initial Super Admin setup has already been completed.');
  end if;

  update public.profiles set role = 'admin' where id = auth.uid();
  insert into public.super_admin_sessions (user_id, auth_session_id, expires_at)
  values (auth.uid(), v_session_id, now() + interval '30 minutes')
  on conflict (user_id, auth_session_id) do update set expires_at = excluded.expires_at;
  insert into public.super_admin_auth_events (user_id, auth_session_id, event_type)
  values (auth.uid(), v_session_id, 'setup');
  return jsonb_build_object('ok', true, 'expires_at', now() + interval '30 minutes');
end;
$$;

create or replace function public.verify_super_admin(p_username text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
set row_security = off
as $$
declare
  v_email text;
  v_confirmed_at timestamptz;
  v_session_id uuid;
  v_failures integer;
  v_hash text;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'message', 'Sign in to your authorized TRELQO account first.'); end if;
  select u.email, u.email_confirmed_at into v_email, v_confirmed_at from auth.users u where u.id = auth.uid();
  if lower(coalesce(v_email, '')) <> 'trelqotechcontact@gmail.com' or v_confirmed_at is null then
    return jsonb_build_object('ok', false, 'message', 'These credentials could not be verified.');
  end if;
  v_session_id := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  if v_session_id is null then return jsonb_build_object('ok', false, 'message', 'Refresh your TRELQO sign-in and try again.'); end if;

  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  select count(*) into v_failures from public.super_admin_auth_events e
  where e.user_id = auth.uid() and e.event_type = 'login_failed' and e.occurred_at > now() - interval '15 minutes';
  if v_failures >= 5 then
    insert into public.super_admin_auth_events (user_id, auth_session_id, event_type) values (auth.uid(), v_session_id, 'rate_limited');
    return jsonb_build_object('ok', false, 'message', 'Too many attempts. Wait 15 minutes before trying again.');
  end if;

  select c.password_hash into v_hash from public.super_admin_credentials c
  where c.singleton_key and c.user_id = auth.uid() and lower(c.admin_username) = lower(trim(coalesce(p_username, '')));
  if v_hash is null or p_password is null or public.crypt(p_password, v_hash) <> v_hash then
    insert into public.super_admin_auth_events (user_id, auth_session_id, event_type) values (auth.uid(), v_session_id, 'login_failed');
    return jsonb_build_object('ok', false, 'message', 'These credentials could not be verified.');
  end if;

  insert into public.super_admin_sessions (user_id, auth_session_id, expires_at)
  values (auth.uid(), v_session_id, now() + interval '30 minutes')
  on conflict (user_id, auth_session_id) do update set expires_at = excluded.expires_at;
  insert into public.super_admin_auth_events (user_id, auth_session_id, event_type) values (auth.uid(), v_session_id, 'login_success');
  return jsonb_build_object('ok', true, 'expires_at', now() + interval '30 minutes');
end;
$$;

create or replace function public.recover_super_admin_credentials(p_username text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
set row_security = off
as $$
declare
  v_user auth.users%rowtype;
  v_session_id uuid;
  v_username text := lower(trim(coalesce(p_username, '')));
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'message', 'Sign in to your authorized TRELQO account first.'); end if;
  select * into v_user from auth.users u where u.id = auth.uid();
  if lower(coalesce(v_user.email, '')) <> 'trelqotechcontact@gmail.com' or v_user.email_confirmed_at is null
     or v_user.last_sign_in_at is null or v_user.last_sign_in_at < now() - interval '10 minutes' then
    return jsonb_build_object('ok', false, 'message', 'Re-enter your TRELQO account password, then retry recovery.');
  end if;
  if v_username !~ '^[a-zA-Z][a-zA-Z0-9_.-]{2,31}$' then
    return jsonb_build_object('ok', false, 'message', 'Use 3–32 letters, numbers, dots, underscores, or hyphens. Start with a letter.');
  end if;
  if p_password is null or char_length(p_password) < 12 or p_password !~ '[A-Z]' or p_password !~ '[a-z]' or p_password !~ '[0-9]' or p_password !~ '[^A-Za-z0-9]' then
    return jsonb_build_object('ok', false, 'message', 'Use at least 12 characters with uppercase, lowercase, a number, and a symbol.');
  end if;
  v_session_id := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  if v_session_id is null then return jsonb_build_object('ok', false, 'message', 'Refresh your TRELQO sign-in and try again.'); end if;
  update public.super_admin_credentials
    set admin_username = v_username, password_hash = public.crypt(p_password, public.gen_salt('bf', 12)), updated_at = now()
    where singleton_key and user_id = auth.uid();
  if not found then return jsonb_build_object('ok', false, 'message', 'Super Admin setup has not been completed yet.'); end if;
  delete from public.super_admin_sessions where user_id = auth.uid();
  insert into public.super_admin_auth_events (user_id, auth_session_id, event_type) values (auth.uid(), v_session_id, 'credential_recovery');
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.logout_super_admin()
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
set row_security = off
as $$
declare v_session_id uuid;
begin
  if auth.uid() is null then return; end if;
  v_session_id := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  delete from public.super_admin_sessions where user_id = auth.uid() and auth_session_id = v_session_id;
  insert into public.super_admin_auth_events (user_id, auth_session_id, event_type) values (auth.uid(), v_session_id, 'logout');
end;
$$;

revoke all on function public.super_admin_setup_status() from public, anon;
revoke all on function public.setup_super_admin(text, text) from public, anon;
revoke all on function public.verify_super_admin(text, text) from public, anon;
revoke all on function public.recover_super_admin_credentials(text, text) from public, anon;
revoke all on function public.logout_super_admin() from public, anon;
grant execute on function public.super_admin_setup_status() to authenticated;
grant execute on function public.setup_super_admin(text, text) to authenticated;
grant execute on function public.verify_super_admin(text, text) to authenticated;
grant execute on function public.recover_super_admin_credentials(text, text) to authenticated;
grant execute on function public.logout_super_admin() to authenticated;

