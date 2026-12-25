begin;

-- Supabase projects commonly install pgcrypto into extensions. Resolve the
-- hashing primitives from either supported schema without weakening bcrypt.
create extension if not exists pgcrypto with schema extensions;

create or replace function public.setup_super_admin(p_username text, p_password text)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, auth, pg_temp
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
    return jsonb_build_object('ok', false, 'message', 'Use 3 to 32 letters, numbers, dots, underscores, or hyphens. Start with a letter.');
  end if;
  if p_password is null or char_length(p_password) < 12 or p_password !~ '[A-Z]' or p_password !~ '[a-z]' or p_password !~ '[0-9]' or p_password !~ '[^A-Za-z0-9]' then
    return jsonb_build_object('ok', false, 'message', 'Use at least 12 characters with uppercase, lowercase, a number, and a symbol.');
  end if;
  v_session_id := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  if v_session_id is null then return jsonb_build_object('ok', false, 'message', 'Refresh your TRELQO sign-in and try again.'); end if;

  insert into public.super_admin_credentials (singleton_key, user_id, admin_username, password_hash)
  values (true, auth.uid(), v_username, extensions.crypt(p_password, extensions.gen_salt('bf', 12)))
  on conflict (singleton_key) do nothing returning user_id into v_inserted_user;
  if v_inserted_user is null then return jsonb_build_object('ok', false, 'message', 'Initial Super Admin setup has already been completed.'); end if;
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
language plpgsql security definer
set search_path = public, extensions, auth, pg_temp
set row_security = off
as $$
declare
  v_session_id uuid;
  v_failures integer;
  v_hash text;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'message', 'Sign in to your authorized TRELQO account first.'); end if;
  if not exists (select 1 from auth.users u where u.id = auth.uid() and lower(u.email) = 'trelqotechcontact@gmail.com' and u.email_confirmed_at is not null) then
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
  if v_hash is null or p_password is null or extensions.crypt(p_password, v_hash) <> v_hash then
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
language plpgsql security definer
set search_path = public, extensions, auth, pg_temp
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
  if v_username !~ '^[a-zA-Z][a-zA-Z0-9_.-]{2,31}$' then return jsonb_build_object('ok', false, 'message', 'Choose a valid admin username.'); end if;
  if p_password is null or char_length(p_password) < 12 or p_password !~ '[A-Z]' or p_password !~ '[a-z]' or p_password !~ '[0-9]' or p_password !~ '[^A-Za-z0-9]' then
    return jsonb_build_object('ok', false, 'message', 'Use at least 12 characters with uppercase, lowercase, a number, and a symbol.');
  end if;
  v_session_id := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  if v_session_id is null then return jsonb_build_object('ok', false, 'message', 'Refresh your TRELQO sign-in and try again.'); end if;
  update public.super_admin_credentials set admin_username = v_username,
    password_hash = extensions.crypt(p_password, extensions.gen_salt('bf', 12)), updated_at = now()
    where singleton_key and user_id = auth.uid();
  if not found then return jsonb_build_object('ok', false, 'message', 'Super Admin setup has not been completed yet.'); end if;
  delete from public.super_admin_sessions where user_id = auth.uid();
  insert into public.super_admin_auth_events (user_id, auth_session_id, event_type) values (auth.uid(), v_session_id, 'credential_recovery');
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.setup_super_admin(text, text) from public, anon;
revoke all on function public.verify_super_admin(text, text) from public, anon;
revoke all on function public.recover_super_admin_credentials(text, text) from public, anon;
grant execute on function public.setup_super_admin(text, text) to authenticated;
grant execute on function public.verify_super_admin(text, text) to authenticated;
grant execute on function public.recover_super_admin_credentials(text, text) to authenticated;
notify pgrst, 'reload schema';
commit;
