create or replace function public.admin_delete_reward_config(kind text, config_key text) returns text
language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
declare tbl text; col text; n int; result text:='deleted';
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
  if kind='mission' then tbl:='reward_missions'; col:='key';
  elsif kind='achievement' then tbl:='reward_achievements'; col:='key';
  elsif kind='category' then tbl:='reward_categories'; col:='category_key';
  else raise exception 'Unknown type'; end if;
  begin
    if kind='mission' and exists(select 1 from reward_mission_claims c join reward_missions m on m.id=c.mission_id where m.key=config_key)
      or kind='achievement' and exists(select 1 from user_reward_achievements where achievement_key=config_key)
      or kind='category' and exists(select 1 from reward_catalog where category_key=config_key) then
      raise foreign_key_violation; end if;
    execute format('delete from %I where %I=$1',tbl,col) using config_key;
  exception when foreign_key_violation then
    execute format('update %I set active=false where %I=$1',tbl,col) using config_key;
    result:='disabled';
  end;
  get diagnostics n = row_count;
  if n=0 then raise exception 'Item not found'; end if;
  insert into reward_admin_audit(admin_id,action,target,details) values(auth.uid(),'config_'||result,config_key,jsonb_build_object('type',kind));
  return result;
end $$;
revoke all on function public.admin_delete_reward_config(text,text) from public, anon;
grant execute on function public.admin_delete_reward_config(text,text) to authenticated;
notify pgrst,'reload schema';
