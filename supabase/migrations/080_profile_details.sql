begin;
create table if not exists public.profile_details (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  category text not null default '' check (category in ('','Personal','Creator','Business')),
  profession text not null default '' check (char_length(profession) <= 120),
  education text not null default '' check (char_length(education) <= 300),
  interests text not null default '' check (char_length(interests) <= 300),
  show_profession boolean not null default false,
  show_education boolean not null default false,
  show_interests boolean not null default false
);
alter table public.profile_details enable row level security;
revoke all on public.profile_details from public, anon;
grant select, insert, update on public.profile_details to authenticated;
drop policy if exists "Own profile details" on public.profile_details;
create policy "Own profile details" on public.profile_details for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- others only ever receive the fields the owner marked visible
create or replace function public.visible_profile_details(target uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select jsonb_build_object('category', d.category,
    'profession', case when d.show_profession then d.profession else '' end,
    'education', case when d.show_education then d.education else '' end,
    'interests', case when d.show_interests then d.interests else '' end)
  from public.profile_details d join public.profiles p on p.id = d.user_id
  where d.user_id = target and p.account_status = 'active'
    and not exists (select 1 from public.blocked_users b where
      (b.user_id = auth.uid() and b.blocked_user_id = target) or (b.user_id = target and b.blocked_user_id = auth.uid()));
$$;
revoke all on function public.visible_profile_details(uuid) from public, anon;
grant execute on function public.visible_profile_details(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
