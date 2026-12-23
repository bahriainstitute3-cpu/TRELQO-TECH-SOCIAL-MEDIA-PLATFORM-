begin;

create or replace function public.remove_recommendation_preference(p_kind text, p_value text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  normalized_value text := lower(trim(coalesce(p_value, '')));
  target_creator_id uuid;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Authentication is required';
  end if;

  if p_kind = 'interest' then
    if char_length(normalized_value) not between 1 and 64 then raise exception 'Invalid topic'; end if;
    update public.user_interests
      set score = 0, updated_at = now()
      where user_id = auth.uid() and lower(interest) = normalized_value;
  elsif p_kind = 'muted_topic' then
    if normalized_value !~ '^[a-z0-9_]{1,64}$' then raise exception 'Invalid topic'; end if;
    delete from public.recommendation_feedback
      where user_id = auth.uid() and feedback_type = 'mute_hashtag' and lower(hashtag) = normalized_value;
    update public.user_interests
      set score = 0, updated_at = now()
      where user_id = auth.uid() and lower(interest) = normalized_value and score < 0;
  elsif p_kind = 'hidden_creator' then
    begin
      target_creator_id := normalized_value::uuid;
    exception when invalid_text_representation then
      raise exception 'Invalid creator';
    end;
    delete from public.recommendation_feedback rf
      where rf.user_id = auth.uid() and rf.feedback_type = 'hide_creator' and rf.creator_id = target_creator_id;
  else
    raise exception 'Invalid preference type';
  end if;
end;
$$;

revoke all on function public.remove_recommendation_preference(text, text) from public, anon;
grant execute on function public.remove_recommendation_preference(text, text) to authenticated;

commit;
