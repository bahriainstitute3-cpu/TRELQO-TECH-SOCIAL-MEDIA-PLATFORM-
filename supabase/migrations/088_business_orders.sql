begin;
create or replace function public.is_business() returns boolean
language sql stable security definer set search_path = public, pg_temp set row_security = off as
$$ select public.is_active_user() and exists(select 1 from business_accounts where user_id=auth.uid() and status='approved') $$;

create or replace function public.my_sales()
returns table(id uuid, order_number text, status text, customer text, phone text, address text, items text, amount numeric, sole boolean, created_at timestamptz)
language sql stable security definer set search_path = public, pg_temp set row_security = off as $$
  select o.id, o.order_number, o.status, o.shipping_name, o.shipping_phone, o.shipping_address||', '||o.shipping_city,
    string_agg(i.product_name||' x'||i.quantity, ', ') filter (where p.owner=auth.uid()),
    sum(i.unit_price*i.quantity) filter (where p.owner=auth.uid()),
    bool_and(coalesce(p.owner=auth.uid(), false)), o.created_at
  from orders o join order_items i on i.order_id=o.id left join products p on p.id=i.product_id
  where public.is_business() group by o.id having bool_or(p.owner=auth.uid()) order by o.created_at desc limit 500
$$;

create or replace function public.seller_update_order(target uuid, next text)
returns void language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare o record;
begin
  select * into o from orders where id=target for update;
  if not public.is_business() or o.id is null
    or not exists(select 1 from order_items where order_id=target)
    or exists(select 1 from order_items i left join products p on p.id=i.product_id where i.order_id=target and p.owner is distinct from auth.uid())
    then raise exception 'You cannot manage this order'; end if;
  if (o.status,next) not in (('pending','confirmed'),('confirmed','processing'),('processing','shipped'),('shipped','delivered'),('pending','cancelled'),('confirmed','cancelled'))
    then raise exception 'Invalid status change'; end if;
  if next='cancelled' then
    update products p set stock_quantity=p.stock_quantity+s.q
    from (select product_id, sum(quantity) q from order_items where order_id=target group by product_id) s where p.id=s.product_id;
  end if;
  update orders set status=next, updated_at=now() where id=target;
  insert into notifications(user_id,actor_id,kind,title,body,target_type,target_id)
  values(o.user_id,auth.uid(),'order_update','Order '||o.order_number||': '||next,'','order',target::text);
end $$;

create or replace function public.set_applicant_status(target uuid, next text)
returns void language plpgsql security definer set search_path = public, pg_temp set row_security = off as $$
declare applicant uuid;
begin
  if not public.is_business() or next not in ('under_review','shortlisted','interview','accepted','rejected') then raise exception 'Not allowed'; end if;
  update job_applications a set status=next from jobs j where a.id=target and j.id=a.job_id and j.owner=auth.uid() returning a.user_id into applicant;
  if applicant is null then raise exception 'Application not found'; end if;
  insert into notifications(user_id,actor_id,kind,title,body,target_type,target_id)
  values(applicant,auth.uid(),'application_update','Job application: '||replace(next,'_',' '),'','job_application',target::text);
end $$;

revoke all on function public.my_sales(), public.seller_update_order(uuid,text), public.set_applicant_status(uuid,text) from public, anon;
grant execute on function public.my_sales(), public.seller_update_order(uuid,text), public.set_applicant_status(uuid,text) to authenticated;
notify pgrst, 'reload schema';
commit;
