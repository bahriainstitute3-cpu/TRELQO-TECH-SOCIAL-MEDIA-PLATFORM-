create or replace function public.admin_adjust_reward_wallet(target_user uuid, delta integer, adjustment_reason text)
returns integer language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
declare bal bigint;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
  if delta is null or delta=0 or abs(delta)>1000000 then raise exception 'Amount must be between 1 and 1000000'; end if;
  perform pg_advisory_xact_lock(hashtextextended('coin-adjust:'||target_user::text,0));
  insert into coin_wallets(user_id) values(target_user) on conflict(user_id) do nothing;
  perform 1 from coin_wallets where user_id=target_user for update;
  select coalesce(sum(amount),0) into bal from coin_transactions where user_id=target_user;
  if bal+delta<0 then raise exception 'Balance cannot go below 0. Current balance: %', bal; end if;
  insert into coin_transactions(user_id,amount,reason,reference_key,actor_id,entry_type)
  values(target_user,delta,coalesce(nullif(trim(adjustment_reason),''),'Admin adjustment'),'admin:'||gen_random_uuid(),auth.uid(),'other');
  insert into reward_admin_audit(admin_id,action,target,details)
  values(auth.uid(),'coins_adjusted',target_user::text,jsonb_build_object('delta',delta,'before',bal));
  return (bal+delta)::integer;
end $$;
revoke all on function public.admin_adjust_reward_wallet(uuid,integer,text) from public, anon;
grant execute on function public.admin_adjust_reward_wallet(uuid,integer,text) to authenticated;
notify pgrst,'reload schema';
