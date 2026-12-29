begin;
-- Business section removed: any member can submit; admin still approves each listing.
drop trigger if exists business_approval on public.products;
drop trigger if exists business_approval on public.jobs;

alter table public.products add column if not exists views integer not null default 0;
create or replace function public.record_product_view(p_product uuid)
returns void language sql security definer set search_path = public, pg_temp set row_security = off as $$
  update products set views = views + 1
  where id = p_product and review_status = 'approved' and owner <> auth.uid()
$$;
revoke all on function public.record_product_view(uuid) from public, anon;
grant execute on function public.record_product_view(uuid) to authenticated;
-- Feed ads also run in Reels.
alter table public.ad_campaigns disable trigger ad_campaign_guard;
update public.ad_campaigns set placements = array_append(placements, 'reels') where 'feed' = any(placements) and not 'reels' = any(placements);
alter table public.ad_campaigns enable trigger ad_campaign_guard;
create or replace function public.ad_add_reels()
returns trigger language plpgsql as $$
begin
  if 'feed' = any(new.placements) and not 'reels' = any(new.placements) then new.placements := array_append(new.placements, 'reels'); end if;
  return new;
end $$;
drop trigger if exists ad_add_reels on public.ad_campaigns;
create trigger ad_add_reels before insert on public.ad_campaigns for each row execute function public.ad_add_reels();
notify pgrst, 'reload schema';
commit;
