-- Per-user conversation controls, message hides, nicknames, and safe profile cards.
create table if not exists public.conversation_user_settings (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  muted_messages boolean not null default false,
  muted_calls boolean not null default false,
  theme text not null default 'default' check (theme in ('default', 'dark', 'light', 'ocean', 'forest', 'rose', 'violet')),
  cleared_at timestamptz,
  hidden_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.conversation_nicknames (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  setter_user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  target_user_id uuid not null references public.profiles(id) on delete cascade,
  nickname text not null check (char_length(trim(nickname)) between 1 and 40),
  updated_at timestamptz not null default now(),
  primary key (conversation_id, setter_user_id, target_user_id),
  check (setter_user_id <> target_user_id or char_length(trim(nickname)) > 0)
);

create table if not exists public.message_user_hides (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  hidden_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

alter table public.messages
  add column if not exists shared_profile_id uuid references public.profiles(id) on delete set null,
  add column if not exists forwarded_from_name text;

alter table public.messages drop constraint if exists messages_message_type_check;
alter table public.messages add constraint messages_message_type_check
  check (message_type in ('text', 'image', 'video', 'voice', 'file', 'post', 'reel', 'link'));
alter table public.messages drop constraint if exists messages_attachment_shape_check;
alter table public.messages add constraint messages_attachment_shape_check check (
  message_type = 'text'
  or (message_type = 'link' and (shared_profile_id is null or char_length(trim(content)) > 0))
  or (message_type in ('image', 'video', 'voice', 'file') and attachment_path is not null)
  or (message_type in ('post', 'reel') and shared_post_id is not null)
) not valid;
alter table public.messages validate constraint messages_attachment_shape_check;
alter table public.messages drop constraint if exists messages_shared_profile_shape_check;
alter table public.messages add constraint messages_shared_profile_shape_check
  check (shared_profile_id is null or message_type = 'link') not valid;
alter table public.messages validate constraint messages_shared_profile_shape_check;

create or replace function public.assert_shared_message_profile_active()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  if new.shared_profile_id is not null and not exists (
    select 1 from public.profiles p where p.id = new.shared_profile_id and p.account_status = 'active'
  ) then
    raise exception 'This profile is not available to share' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists messages_shared_profile_active_guard on public.messages;
create trigger messages_shared_profile_active_guard
before insert or update of shared_profile_id on public.messages
for each row execute function public.assert_shared_message_profile_active();

alter table public.conversation_user_settings enable row level security;
alter table public.conversation_nicknames enable row level security;
alter table public.message_user_hides enable row level security;

drop policy if exists "Members read own conversation settings" on public.conversation_user_settings;
create policy "Members read own conversation settings" on public.conversation_user_settings
  for select to authenticated using (user_id = auth.uid() and public.is_conversation_member(conversation_id));
drop policy if exists "Members insert own conversation settings" on public.conversation_user_settings;
create policy "Members insert own conversation settings" on public.conversation_user_settings
  for insert to authenticated with check (user_id = auth.uid() and public.is_active_user() and public.is_conversation_member(conversation_id));
drop policy if exists "Members update own conversation settings" on public.conversation_user_settings;
create policy "Members update own conversation settings" on public.conversation_user_settings
  for update to authenticated using (user_id = auth.uid() and public.is_conversation_member(conversation_id))
  with check (user_id = auth.uid() and public.is_active_user() and public.is_conversation_member(conversation_id));
drop policy if exists "Members delete own conversation settings" on public.conversation_user_settings;
create policy "Members delete own conversation settings" on public.conversation_user_settings
  for delete to authenticated using (user_id = auth.uid() and public.is_conversation_member(conversation_id));

drop policy if exists "Members read conversation nicknames" on public.conversation_nicknames;
create policy "Members read conversation nicknames" on public.conversation_nicknames
  for select to authenticated using (setter_user_id = auth.uid() and public.is_conversation_member(conversation_id));
drop policy if exists "Members set conversation nicknames" on public.conversation_nicknames;
create policy "Members set conversation nicknames" on public.conversation_nicknames
  for insert to authenticated with check (
    setter_user_id = auth.uid() and public.is_active_user() and public.is_conversation_member(conversation_id)
    and exists (select 1 from public.conversation_members cm where cm.conversation_id = public.conversation_nicknames.conversation_id and cm.user_id = public.conversation_nicknames.target_user_id and cm.status <> 'declined')
  );
drop policy if exists "Members update conversation nicknames" on public.conversation_nicknames;
create policy "Members update conversation nicknames" on public.conversation_nicknames
  for update to authenticated using (setter_user_id = auth.uid() and public.is_conversation_member(conversation_id))
  with check (
    setter_user_id = auth.uid() and public.is_active_user() and public.is_conversation_member(conversation_id)
    and exists (select 1 from public.conversation_members cm where cm.conversation_id = public.conversation_nicknames.conversation_id and cm.user_id = public.conversation_nicknames.target_user_id and cm.status <> 'declined')
  );
drop policy if exists "Members remove own conversation nicknames" on public.conversation_nicknames;
create policy "Members remove own conversation nicknames" on public.conversation_nicknames
  for delete to authenticated using (setter_user_id = auth.uid() and public.is_conversation_member(conversation_id));

drop policy if exists "Members read own message hides" on public.message_user_hides;
create policy "Members read own message hides" on public.message_user_hides
  for select to authenticated using (
    user_id = auth.uid() and exists (select 1 from public.messages m where m.id = message_id and public.can_read_conversation_messages(m.conversation_id))
  );
drop policy if exists "Members hide messages for themselves" on public.message_user_hides;
create policy "Members hide messages for themselves" on public.message_user_hides
  for insert to authenticated with check (
    user_id = auth.uid() and public.is_active_user()
    and exists (select 1 from public.messages m where m.id = message_id and public.can_read_conversation_messages(m.conversation_id))
  );
drop policy if exists "Members remove own message hides" on public.message_user_hides;
create policy "Members remove own message hides" on public.message_user_hides
  for delete to authenticated using (user_id = auth.uid());

create index if not exists conversation_user_settings_user_idx
  on public.conversation_user_settings(user_id, hidden_at);
create index if not exists message_user_hides_user_idx
  on public.message_user_hides(user_id, message_id);

drop policy if exists "Users report message senders" on public.message_reports;
create policy "Users report message senders" on public.message_reports
  for insert to authenticated with check (
    reporter_id = auth.uid() and reporter_id <> reported_user_id and public.is_active_user()
    and (
      (message_id is not null and exists (
        select 1 from public.messages m where m.id = message_id and m.sender = reported_user_id
          and public.can_read_conversation_messages(m.conversation_id)
      ))
      or (message_id is null and exists (
        select 1 from public.conversation_members own_member
        join public.conversation_members reported_member using (conversation_id)
        where own_member.user_id = auth.uid() and own_member.status in ('accepted', 'pending')
          and reported_member.user_id = reported_user_id and reported_member.status in ('accepted', 'pending')
          and public.is_conversation_member(own_member.conversation_id)
      ))
    )
  );

revoke all on public.conversation_user_settings, public.conversation_nicknames, public.message_user_hides from anon;
grant select, insert, update, delete on public.conversation_user_settings, public.conversation_nicknames, public.message_user_hides to authenticated;

