begin;
alter table public.ad_campaigns
  add column if not exists contact_name text,
  add column if not exists contact_type text check (contact_type in ('whatsapp', 'mobile')),
  add column if not exists contact_country_code text,
  add column if not exists contact_phone text,
  add column if not exists payment_status text;
-- Campaigns created before this upgrade keep running
alter table public.ad_campaigns disable trigger ad_campaign_guard;
update public.ad_campaigns set payment_status = case when review_status = 'approved' then 'paid' else 'unpaid' end where payment_status is null;
alter table public.ad_campaigns enable trigger ad_campaign_guard;
alter table public.ad_campaigns alter column payment_status set default 'unpaid', alter column payment_status set not null;
alter table public.ad_campaigns drop constraint if exists ad_campaigns_review_status_check;
alter table public.ad_campaigns add constraint ad_campaigns_review_status_check
  check (review_status in ('draft', 'submitted', 'approved', 'rejected', 'suspended', 'changes_requested', 'stopped'));
alter table public.ad_reviews drop constraint if exists ad_reviews_decision_check;
alter table public.ad_reviews add constraint ad_reviews_decision_check
  check (decision in ('approved', 'rejected', 'suspended', 'changes_requested', 'stopped'));

create or replace function public.enforce_ad_rules() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' and not public.is_admin() then
    new.payment_status := 'unpaid';
    if char_length(trim(coalesce(new.contact_name, ''))) < 2 or new.contact_type is null
      or coalesce(new.contact_country_code, '') !~ '^\+[1-9][0-9]{0,3}$' or coalesce(new.contact_phone, '') !~ '^[0-9]{6,14}$' then
      raise exception 'A contact name and a valid contact number are required';
    end if;
  elsif tg_op = 'UPDATE' and new.payment_status is distinct from old.payment_status and not public.is_admin() then
    raise exception 'Only an administrator can change payment status';
  end if;
  if new.status = 'active' and new.payment_status <> 'paid' then new.status := 'paused'; end if;
  return new;
end $$;
drop trigger if exists ad_campaign_rules on public.ad_campaigns;
create trigger ad_campaign_rules before insert or update on public.ad_campaigns for each row execute function public.enforce_ad_rules();

-- Let resubmit_ad_campaign pass the existing owner guard
do $$ declare body text := pg_get_functiondef('public.guard_ad_campaign_write()'::regprocedure);
begin
  if position('app.ad_resubmit' in body) = 0 then
    execute replace(body, 'if public.is_admin() then return new; end if;',
      'if public.is_admin() or current_setting(''app.ad_resubmit'', true) = ''1'' then return new; end if;');
  end if;
end $$;

create or replace function public.resubmit_ad_campaign(p_id uuid, p_title text, p_content text, p_url text, p_phone text)
returns void language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  if p_url !~* '^https?://[^[:space:]]+$' or p_phone !~ '^[0-9]{6,14}$' then raise exception 'Enter a valid website and phone number'; end if;
  perform set_config('app.ad_resubmit', '1', true);
  update public.ad_campaigns set title = trim(p_title), content = trim(p_content), destination_url = p_url, contact_phone = p_phone,
    review_status = 'submitted', status = 'paused', rejection_reason = null, updated_at = now()
  where id = p_id and owner = auth.uid() and review_status = 'changes_requested';
  if not found then raise exception 'This campaign cannot be resubmitted'; end if;
  perform set_config('app.ad_resubmit', '0', true);
end $$;

create or replace function public.review_ad_campaign(p_campaign_id uuid, p_decision text, p_reason text default '')
returns void language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  if p_decision not in ('approved', 'rejected', 'suspended', 'changes_requested', 'stopped') then raise exception 'Invalid review decision'; end if;
  update public.ad_campaigns set review_status = p_decision,
    status = case when p_decision = 'approved' then 'active' else 'paused' end,
    rejection_reason = case when p_decision = 'approved' then null else left(trim(coalesce(p_reason, '')), 1000) end,
    reviewed_at = now(), updated_at = now()
  where id = p_campaign_id and review_status <> 'stopped';
  if not found then raise exception 'Campaign not found or already stopped'; end if;
  insert into public.ad_reviews(campaign_id, reviewer_id, decision, reason)
  values (p_campaign_id, auth.uid(), p_decision, left(trim(coalesce(p_reason, '')), 1000));
end $$;

create or replace function public.admin_mark_ad_paid(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  update public.ad_campaigns set payment_status = 'paid',
    status = case when review_status = 'approved' then 'active' else status end, updated_at = now() where id = p_id;
end $$;

create or replace function public.admin_ad_advertisers()
returns table(id uuid, name text, username text, avatar_url text, email text)
language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select p.id, p.name::text, p.username::text, p.avatar_url::text, u.email::text
  from public.profiles p join auth.users u on u.id = p.id
  where public.is_admin() and p.id in (select owner from public.ad_campaigns);
$$;

revoke all on function public.resubmit_ad_campaign(uuid, text, text, text, text), public.admin_mark_ad_paid(uuid), public.admin_ad_advertisers() from public, anon;
grant execute on function public.resubmit_ad_campaign(uuid, text, text, text, text), public.admin_mark_ad_paid(uuid), public.admin_ad_advertisers() to authenticated;
notify pgrst, 'reload schema';
commit;
