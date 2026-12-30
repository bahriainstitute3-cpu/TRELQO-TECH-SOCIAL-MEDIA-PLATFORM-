create or replace function public.admin_rewards_analytics(search_text text default '') returns jsonb
language plpgsql stable security definer set search_path=public,auth,pg_temp set row_security=off as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
  return jsonb_build_object(
    'accounts', (select count(*) from auth.users),
    'circulation', (select coalesce(sum(amount),0) from coin_transactions),
    'purchases', (select count(*) from reward_purchase_history),
    'days', (select jsonb_agg(jsonb_build_object('day',d::date,
        'earned',(select coalesce(sum(amount),0) from coin_transactions where amount>0 and created_at>=d and created_at<d+interval '1 day'),
        'spent',(select coalesce(-sum(amount),0) from coin_transactions where amount<0 and created_at>=d and created_at<d+interval '1 day')) order by d)
      from generate_series(current_date-13,current_date,interval '1 day') d),
    'items', (select coalesce(jsonb_agg(x),'[]') from (select c.name, count(*) sold, sum(h.purchase_price) coins
      from reward_purchase_history h join reward_catalog c on c.item_key=h.item_key group by c.name order by count(*) desc limit 8) x),
    'users', (select coalesce(jsonb_agg(x),'[]') from (select u.id, u.email, coalesce(p.name,'(no profile)') as name,
        coalesce(p.account_status::text,'missing') as status,
        (select coalesce(sum(amount),0) from coin_transactions t where t.user_id=u.id) as balance
      from auth.users u left join profiles p on p.id=u.id
      where search_text='' or u.email ilike '%'||search_text||'%' or p.name ilike '%'||search_text||'%'
      order by u.created_at desc limit 100) x));
end $$;
revoke all on function public.admin_rewards_analytics(text) from public, anon;
grant execute on function public.admin_rewards_analytics(text) to authenticated;
notify pgrst,'reload schema';
