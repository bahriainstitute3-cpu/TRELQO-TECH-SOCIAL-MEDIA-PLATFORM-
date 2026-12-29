begin;

-- 1 profile link for everyone, 5 for verified accounts (enforced in the database).
create or replace function public.enforce_profile_link_limit()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare
  total int := coalesce(cardinality(new.links), 0)
    + (coalesce(new.website, '') <> '')::int + (coalesce(new.instagram_url, '') <> '')::int
    + (coalesce(new.linkedin_url, '') <> '')::int + (coalesce(new.youtube_url, '') <> '')::int;
  allowed int := case when coalesce(new.verification_badge, '') = '' then 1 else 5 end;
begin
  if total > allowed then
    raise exception 'You can add up to % profile link(s).', allowed using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_link_limit on public.profiles;
create trigger profiles_link_limit
  before insert or update of links, website, instagram_url, linkedin_url, youtube_url on public.profiles
  for each row execute function public.enforce_profile_link_limit();

commit;
