begin;

-- The message activity trigger added in migration 044 writes kind='message'.
-- Extend the existing allow-list without replacing its other accepted kinds.
do $$
declare
  existing_check text;
begin
  select pg_get_expr(conbin, conrelid)
    into existing_check
  from pg_constraint
  where conrelid = 'public.notifications'::regclass
    and conname = 'notifications_kind_check'
    and contype = 'c';

  if existing_check is null then
    raise exception 'Expected constraint public.notifications_kind_check was not found';
  end if;

  alter table public.notifications drop constraint notifications_kind_check;
  execute format(
    'alter table public.notifications add constraint notifications_kind_check check ((%s) or kind = %L)',
    existing_check,
    'message'
  );
end;
$$;

notify pgrst, 'reload schema';
commit;
