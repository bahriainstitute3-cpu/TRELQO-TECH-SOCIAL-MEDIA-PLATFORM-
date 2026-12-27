create table public.post_polls (
  post_id uuid primary key references public.posts(id) on delete cascade,
  question text not null check (char_length(question) between 1 and 140),
  options text[] not null check (cardinality(options) between 2 and 4),
  counts int[] not null default '{0,0,0,0}',
  ends_at timestamptz not null default now() + interval '7 days'
);
create table public.post_poll_votes (
  post_id uuid not null references public.post_polls(post_id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  option_index int not null check (option_index between 0 and 3),
  primary key (post_id, user_id)
);
alter table public.post_polls enable row level security;
alter table public.post_poll_votes enable row level security;
grant select, insert on public.post_polls, public.post_poll_votes to authenticated;

create policy "see poll if post visible" on public.post_polls for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id));
create policy "owner adds poll" on public.post_polls for insert to authenticated
  with check (counts = '{0,0,0,0}' and exists (select 1 from public.posts p where p.id = post_id and p.owner = auth.uid()));
create policy "see own vote or own poll" on public.post_poll_votes for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.posts p where p.id = post_id and p.owner = auth.uid()));
create policy "vote once" on public.post_poll_votes for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.post_polls q
    where q.post_id = post_poll_votes.post_id and q.ends_at > now() and option_index < cardinality(q.options)));

create function public.count_poll_vote() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update post_polls set counts[new.option_index + 1] = counts[new.option_index + 1] + 1 where post_id = new.post_id;
  return new;
end $$;
create trigger count_poll_vote after insert on public.post_poll_votes for each row execute function public.count_poll_vote();
