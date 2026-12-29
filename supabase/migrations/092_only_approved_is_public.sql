begin;
do $$ declare t text; begin
  foreach t in array array['products','services_catalog','jobs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I alter column review_status set default ''pending''', t);
    execute format('drop policy if exists approved_only on public.%I', t);
    execute format('create policy approved_only on public.%I as restrictive for select to anon, authenticated using (review_status = ''approved'' or owner = auth.uid() or public.has_permission(''approvals''))', t);
  end loop;
end $$;
commit;
