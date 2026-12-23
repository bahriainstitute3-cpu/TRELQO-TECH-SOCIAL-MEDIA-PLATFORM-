create table profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null default 'New user' check (char_length(name) between 1 and 60)
);
create table services (
  id bigint generated always as identity primary key,
  owner uuid not null default auth.uid() references profiles on delete cascade,
  title text not null check (char_length(title) between 3 and 80),
  description text not null check (char_length(description) <= 1000),
  price int not null check (price >= 0),
  city text not null check (char_length(city) <= 40),
  created_at timestamptz not null default now()
);
alter table profiles enable row level security;
alter table services enable row level security;
create policy "read profiles" on profiles for select using (true);
create policy "edit own profile" on profiles for update using (auth.uid() = id) with check (auth.uid() = id);
create policy "read services" on services for select using (true);
create policy "add own service" on services for insert with check (auth.uid() = owner);
create policy "delete own service" on services for delete using (auth.uid() = owner);

create function new_user() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into profiles (id, name)
  values (new.id, coalesce(nullif(left(new.raw_user_meta_data->>'name', 60), ''), 'New user'))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_signup after insert on auth.users for each row execute function new_user();
