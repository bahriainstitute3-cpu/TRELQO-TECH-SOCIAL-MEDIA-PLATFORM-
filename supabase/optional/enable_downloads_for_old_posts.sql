-- OPTIONAL: turns downloads ON for every existing public post.
-- It also overrides any creator who had left downloads switched off.
-- Run in Supabase > SQL Editor only if you want that.
update public.posts set allow_download = true where visibility = 'public';
