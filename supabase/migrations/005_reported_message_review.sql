-- Allow administrators to review only a specific message submitted in a
-- participant-created abuse report. Never exposes conversation history.
create or replace function public.admin_get_reported_message(target_report uuid)
returns table (message_id uuid, sender_name text, message_type text, content text, created_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  v_message_id uuid;
  v_sender_name text;
  v_message_type text;
  v_content text;
  v_created_at timestamptz;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select m.id, coalesce(p.name, 'Member'), m.message_type, m.content, m.created_at
  into v_message_id, v_sender_name, v_message_type, v_content, v_created_at
  from public.message_reports mr
  join public.messages m on m.id = mr.message_id
  left join public.profiles p on p.id = m.sender
  where mr.id = target_report;
  if not found then raise exception 'Reported message is unavailable'; end if;

  insert into public.admin_logs (admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'review_reported_message', 'message_report', target_report::text,
    jsonb_build_object('message_id', v_message_id));
  return query select v_message_id, v_sender_name, v_message_type, v_content, v_created_at;
end;
$$;
revoke all on function public.admin_get_reported_message(uuid) from public;
grant execute on function public.admin_get_reported_message(uuid) to authenticated;
