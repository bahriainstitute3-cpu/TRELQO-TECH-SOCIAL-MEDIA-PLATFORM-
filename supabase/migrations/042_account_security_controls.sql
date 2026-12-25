begin;

-- Add owner-scoped session controls. Session IDs come from the signed Auth JWT;
-- no access/refresh tokens are persisted by TRELQO.
create or replace function public.is_active_user()
returns boolean language sql stable security definer
set search_path = public, auth, pg_temp set row_security = off as $$
  select auth.uid() is not null
    and exists(select 1 from public.profiles p where p.id = auth.uid() and p.account_status = 'active')
    and exists(select 1 from auth.sessions s where s.user_id = auth.uid() and s.id::text = auth.jwt() ->> 'session_id')
    and (
      not exists(select 1 from auth.mfa_factors mf where mf.user_id = auth.uid() and mf.status = 'verified')
      or auth.jwt() ->> 'aal' = 'aal2'
    );
$$;
revoke all on function public.is_active_user() from public;
grant execute on function public.is_active_user() to anon, authenticated;

create or replace function public.get_my_auth_sessions()
returns table(session_id uuid, created_at timestamptz, last_active_at timestamptz, device text, ip_address text, is_current boolean)
language plpgsql stable security definer
set search_path = public, auth, pg_temp set row_security = off as $$
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Complete sign-in verification first' using errcode = '42501'; end if;
  return query select s.id, s.created_at, s.updated_at,
    left(coalesce(s.user_agent, 'Unknown device'), 300), s.ip::text,
    s.id::text = auth.jwt() ->> 'session_id'
  from auth.sessions s where s.user_id = auth.uid()
  order by (s.id::text = auth.jwt() ->> 'session_id') desc, s.updated_at desc;
end;
$$;
revoke all on function public.get_my_auth_sessions() from public, anon;
grant execute on function public.get_my_auth_sessions() to authenticated;

create or replace function public.revoke_my_auth_session(target_session_id uuid)
returns boolean language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Complete sign-in verification first' using errcode = '42501'; end if;
  if target_session_id::text = auth.jwt() ->> 'session_id' then raise exception 'Use Log out to end the current session'; end if;
  delete from auth.sessions where id = target_session_id and user_id = auth.uid();
  if not found then raise exception 'Session not found or already ended'; end if;
  insert into public.account_security_events(profile_id, actor_auth_id, event_type, metadata)
  values(auth.uid(), auth.uid(), 'session_revoked', jsonb_build_object('session_id', target_session_id));
  return true;
end;
$$;
revoke all on function public.revoke_my_auth_session(uuid) from public, anon;
grant execute on function public.revoke_my_auth_session(uuid) to authenticated;

create or replace function public.revoke_other_auth_sessions()
returns integer language plpgsql security definer
set search_path = public, auth, pg_temp set row_security = off as $$
declare removed integer;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Complete sign-in verification first' using errcode = '42501'; end if;
  delete from auth.sessions where user_id = auth.uid() and id::text <> auth.jwt() ->> 'session_id';
  get diagnostics removed = row_count;
  insert into public.account_security_events(profile_id, actor_auth_id, event_type, metadata)
  values(auth.uid(), auth.uid(), 'other_sessions_revoked', jsonb_build_object('count', removed));
  return removed;
end;
$$;
revoke all on function public.revoke_other_auth_sessions() from public, anon;
grant execute on function public.revoke_other_auth_sessions() to authenticated;

create or replace function public.record_my_mfa_change(p_enabled boolean)
returns void language plpgsql security definer
set search_path = public, pg_temp set row_security = off as $$
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Authentication required' using errcode = '42501'; end if;
  insert into public.account_security_events(profile_id, actor_auth_id, event_type)
  values(auth.uid(), auth.uid(), case when p_enabled then 'mfa_enabled' else 'mfa_disabled' end);
  insert into public.notifications(user_id, actor_id, kind, title, body, target_type, target_id)
  values(auth.uid(), auth.uid(), 'system',
    case when p_enabled then 'Two-step verification enabled' else 'Two-step verification disabled' end,
    case when p_enabled then 'An authenticator app was added to your TRELQO account.' else 'Two-step verification was removed from your TRELQO account.' end,
    'security', 'mfa');
end;
$$;
revoke all on function public.record_my_mfa_change(boolean) from public, anon;
grant execute on function public.record_my_mfa_change(boolean) to authenticated;

alter table public.account_security_events drop constraint if exists account_security_events_event_type_check;
alter table public.account_security_events add constraint account_security_events_event_type_check check (event_type in (
  'deactivation_requested', 'account_reactivated', 'deletion_requested', 'deletion_cancelled', 'export_requested',
  'screen_time_reminder_changed', 'admin_screen_time_viewed', 'session_revoked', 'other_sessions_revoked', 'mfa_enabled', 'mfa_disabled'
));

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values('account-exports', 'account-exports', false, 52428800, array['application/json'])
on conflict (id) do update set public = false, file_size_limit = 52428800, allowed_mime_types = array['application/json'];
drop policy if exists account_exports_owner_read on storage.objects;
-- Export objects are served only by the authenticated Edge Function using a
-- short-lived signed URL. Browser roles never receive bucket read access.
revoke all on storage.objects from anon;

notify pgrst, 'reload schema';
commit;
