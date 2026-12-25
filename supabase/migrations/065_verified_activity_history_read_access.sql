begin;

-- The admin panel reads verification history through the authenticated
-- Supabase client. RLS remains the row-level boundary: members see their own
-- history and administrators can review all rows.
alter table public.verification_history enable row level security;
revoke all on table public.verification_history from anon;
grant select on table public.verification_history to authenticated;

drop policy if exists verification_history_read on public.verification_history;
create policy verification_history_read on public.verification_history
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- The Verified Activity admin page subscribes to this table for live history.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'verification_history'
     ) then
    begin
      alter publication supabase_realtime add table public.verification_history;
    exception when insufficient_privilege then
      raise warning 'Could not add verification_history to supabase_realtime; add it in Database > Publications.';
    end;
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
