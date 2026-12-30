begin;
drop function if exists public.request_creator_payout(text,jsonb);
create or replace function public.apply_reward_referral(code text) returns boolean
language plpgsql security definer set search_path=public,auth,pg_temp set row_security=off as $$
declare me uuid:=auth.uid(); inviter uuid;
begin
  if me is null or not public.is_active_user() then raise exception 'Active account required'; end if;
  select user_id into inviter from reward_progress where upper(referral_code)=upper(trim(code));
  if inviter is null then raise exception 'Referral code is invalid'; end if;
  if inviter=me then raise exception 'You cannot use your own referral code'; end if;
  if not exists(select 1 from auth.users where id=me and created_at>now()-interval '7 days') then
    raise exception 'Referral is only for new accounts'; end if;
  perform pg_advisory_xact_lock(hashtextextended('reward-referral:'||inviter::text,0));
  if exists(select 1 from reward_referrals where referred_id=me) then raise exception 'A referral code has already been applied'; end if;
  insert into reward_referrals(referrer_id,referred_id,status,resolved_at) values(inviter,me,'successful',now());
  if (select count(*) from reward_referrals where referrer_id=inviter and status='successful'
      and created_at>=date_trunc('month',now()))<=10 then
    insert into coin_transactions(user_id,amount,reason,reference_key,actor_id,entry_type)
    values(inviter,10,'Referral reward: invited member joined','referral-invite:'||me::text,me,'other')
    on conflict(user_id,reference_key) do nothing;
  end if;
  return true;
end $$;
create or replace function public.get_my_monetization() returns jsonb
language plpgsql security definer set search_path=public,auth,pg_temp as $$
declare u uuid:=auth.uid(); s monetization_settings; p int; r int; f int; l int; c int; a creator_accounts;
begin
  if u is null then raise exception 'Sign in required'; end if;
  select * into s from monetization_settings;
  select ((coalesce(pr.name,'') not in ('','New user'))::int+(coalesce(pr.username,'')<>'')::int
    +(coalesce(d.category,'')<>'')::int+(coalesce(d.profession,'')<>'')::int
    +(coalesce(d.education,'')<>'')::int+(coalesce(d.interests,'')<>'')::int)*100/6
    into p from profiles pr left join profile_details d on d.user_id=pr.id where pr.id=u;
  select count(*) into r from reward_referrals x join auth.users au on au.id=x.referred_id
    where x.referrer_id=u and x.status='successful' and au.email_confirmed_at is not null and au.last_sign_in_at is not null;
  select count(*) into f from follows x join auth.users au on au.id=x.follower where x.followed=u and au.email_confirmed_at is not null;
  select count(*) into l from post_likes x join posts po on po.id=x.post_id where po.owner=u and x.user_id<>u;
  select count(distinct (x.post_id,lower(trim(x.content)))) into c from post_comments x join posts po on po.id=x.post_id where x.owner=u and po.owner<>u;
  insert into creator_accounts(user_id,unlocked_at) values(u, case when s.enabled and p>=s.profile_percent and r>=s.referrals
    and f>=s.followers and l>=s.likes and c>=s.comments then now() end)
    on conflict(user_id) do update set unlocked_at=coalesce(creator_accounts.unlocked_at,excluded.unlocked_at) returning * into a;
  return jsonb_build_object('unlocked', s.enabled and a.unlocked_at is not null and not a.suspended,
    'requirements', jsonb_build_array(jsonb_build_array('Profile %',p,s.profile_percent), jsonb_build_array('Verified referrals',r,s.referrals),
    jsonb_build_array('Followers',f,s.followers), jsonb_build_array('Likes received',l,s.likes), jsonb_build_array('Comments written',c,s.comments)));
end $$;
notify pgrst,'reload schema';
commit;
