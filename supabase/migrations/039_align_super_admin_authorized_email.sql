begin;

-- Align the one-time Super Admin allow-list with the verified founder email
-- used by the application account: trelqotechcontact@gmail.com.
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
      raise exception 'Expected previous Super Admin allow-list value was not found in %', function_signature;
    end if;
    execute replace(definition, 'trelqtechcontact@gmail.com', 'trelqotechcontact@gmail.com');
  end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
