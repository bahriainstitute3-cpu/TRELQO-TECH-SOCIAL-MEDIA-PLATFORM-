-- Admin dashboard live refresh sources. Private message tables are deliberately
-- excluded; the dashboard refreshes on message abuse-report metadata only.
do $$
declare
  table_name text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach table_name in array array[
      'profiles', 'posts', 'post_likes', 'post_comments',
      'reports', 'message_reports', 'orders', 'service_bookings', 'job_applications'
    ] loop
      if to_regclass(format('public.%I', table_name)) is not null
         and not exists (
           select 1 from pg_publication_tables
           where pubname = 'supabase_realtime'
             and schemaname = 'public'
             and tablename = table_name
         ) then
        begin
          execute format('alter publication supabase_realtime add table public.%I', table_name);
        exception when insufficient_privilege then
          raise warning 'Could not add public.% to supabase_realtime; add it manually in Database > Publications.', table_name;
        end;
      end if;
    end loop;
  else
    raise warning 'Supabase Realtime publication was not found; admin dashboard will need manual refresh.';
  end if;
end;
$$;
