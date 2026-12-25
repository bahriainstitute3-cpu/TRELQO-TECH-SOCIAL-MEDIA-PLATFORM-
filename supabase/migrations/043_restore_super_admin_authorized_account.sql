begin;

-- Restore the allow-list to the verified admin identity without changing the
-- existing credential row, password hash, role, or session table.
do $$
declare
  function_signature regprocedure;
  definition text;
  signatures regprocedure[] := array[
    'public.is_admin()'::regprocedure,
    'public.super_admin_setup_status()'::regprocedure,
    'public.setup_super_admin(text,text)'::regprocedure,
    'public.verify_super_admin(text,text)'::regprocedure,
    'public.recover_super_admin_credentials(text,text)'::regprocedure
  ];
begin
  foreach function_signature in array signatures loop
    definition := pg_get_functiondef(function_signature);
    if position('trelqtechcontact@gmail.com' in definition) = 0 then
      if position('trelqotechcontact@gmail.com' in definition) = 0 then
        raise exception 'Expected Super Admin allow-list value was not found in %', function_signature;
      end if;
      definition := replace(definition, 'trelqotechcontact@gmail.com', 'trelqtechcontact@gmail.com');
      execute definition;
    end if;
  end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
