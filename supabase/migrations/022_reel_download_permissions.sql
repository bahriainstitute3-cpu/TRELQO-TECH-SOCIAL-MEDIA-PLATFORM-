begin;

alter table public.posts
  add column if not exists allow_download boolean not null default false;

comment on column public.posts.allow_download is
  'Creator opt-in for downloading video posts. Existing posts default to downloads disabled.';

commit;
