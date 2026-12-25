begin;

-- Award the existing referral owner 10 coins when a signed-in member applies
-- their code. The referral row and ledger transaction commit atomically.
-- Each account can apply one referral code, and each referrer can earn for at
-- most ten accepted referrals per calendar month.
drop function if exists public.apply_reward_referral(text);

create function public.apply_reward_referral(code text)
returns boolean
language plpgsql security definer
set search_path = public, auth, pg_temp
set row_security = off as $$
declare
  invitee uuid := auth.uid();
  inviter uuid;
  monthly_rewards integer;
begin
  if invitee is null or not public.is_active_user() then
    raise exception 'Active account required' using errcode = '42501';
  end if;

  select user_id into inviter
  from public.reward_progress
  where upper(referral_code) = upper(trim(code));

  if inviter is null then raise exception 'Referral code is invalid'; end if;
  if inviter = invitee then raise exception 'You cannot use your own referral code'; end if;

  -- Serialize monthly cap checks for this inviter, including concurrent claims.
  perform pg_advisory_xact_lock(hashtextextended(
    'reward-referral:' || inviter::text || ':' || to_char(date_trunc('month', now()), 'YYYY-MM'), 0));

  if exists (select 1 from public.reward_referrals where referred_id = invitee) then
    raise exception 'A referral code has already been applied to this account';
  end if;

  select count(*) into monthly_rewards
  from public.reward_referrals
  where referrer_id = inviter
    and status = 'successful'
    and created_at >= date_trunc('month', now());

  if monthly_rewards >= 10 then
    raise exception 'This inviter has reached the 10 rewarded referrals per month limit';
  end if;

  insert into public.reward_referrals(referrer_id, referred_id, status, resolved_at)
  values (inviter, invitee, 'successful', now());

  insert into public.coin_transactions(user_id, amount, reason, reference_key, actor_id, entry_type)
  values (inviter, 10, 'Referral reward: invited member joined',
    'referral-invite:' || invitee::text, invitee, 'other')
  on conflict (user_id, reference_key) do nothing;

  return true;
end;
$$;

revoke all on function public.apply_reward_referral(text) from public, anon;
grant execute on function public.apply_reward_referral(text) to authenticated;

notify pgrst, 'reload schema';
commit;
