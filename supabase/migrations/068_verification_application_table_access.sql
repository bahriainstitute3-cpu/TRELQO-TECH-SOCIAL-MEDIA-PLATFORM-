begin;

-- Table privileges are required in addition to RLS policies. Keep application
-- reads and inserts available to signed-in users; existing RLS policies limit
-- reads to the applicant/admin and inserts to the applicant's pending request.
revoke all on table public.verification_applications from anon;
grant select, insert on table public.verification_applications to authenticated;

notify pgrst, 'reload schema';
commit;
