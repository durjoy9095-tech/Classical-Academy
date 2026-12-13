-- Migration 018: ডেলিভারি এলাকা — বিভাগ / জেলা / উপজেলা বেছে নেওয়া; চার্জ "নিজের জেলার ভেতরে/বাইরে" (শুরুতে নোয়াখালী: ১০০ / ১৩০)
-- ভেতরে না বাইরে তা সার্ভার জেলার নাম দেখে ঠিক করে — ব্রাউজারে কেউ বদলাতে পারে না। (Needs migration_014 and 015.) Safe to run more than once.

alter table public.orders add column if not exists ship_division text;
alter table public.orders add column if not exists ship_district text;
alter table public.orders add column if not exists ship_upazila text;

insert into public.site_settings(key, value) values ('shipping', '{"inside":100,"outside":130,"free_over":0,"note":"","home_district":"নোয়াখালী"}'::jsonb)
  on conflict (key) do nothing;
-- still on the old defaults (60/120)? move to 100/130; anything the admin already changed is kept
update public.site_settings set value = value || '{"inside":100,"outside":130}'::jsonb
  where key = 'shipping' and (value->>'inside') = '60' and (value->>'outside') = '120';
update public.site_settings set value = value || '{"home_district":"নোয়াখালী"}'::jsonb
  where key = 'shipping' and coalesce(value->>'home_district','') = '';

drop function if exists public.checkout(text, text, text, text, text, text, text, text);
drop function if exists public.checkout(text, text, text, text, text, text, text, text, text, text);
create or replace function public.checkout(p_method text, p_trx text, p_phone text, p_promo text default null, p_address text default null,
                                           p_name text default null, p_ship_phone text default null, p_division text default null, p_district text default null, p_upazila text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); oid uuid; sub numeric; total numeric; pct int := 0; disc numeric := 0; v_code text; r record;
        has_phys boolean := false; fee numeric := 0; st jsonb; v_zone text; v_home text; v_div text := nullif(left(trim(coalesce(p_division,'')),60),''); v_dist text := nullif(left(trim(coalesce(p_district,'')),60),''); v_upz text := nullif(left(trim(coalesce(p_upazila,'')),80),''); v_inside numeric := 0; v_outside numeric := 0; v_free numeric := 0;
        v_name text := nullif(trim(coalesce(p_name,'')),''); v_sp text := regexp_replace(coalesce(p_ship_phone,''), '[^0-9]', '', 'g');
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if not public.is_active_user() then raise exception 'not allowed'; end if;
  -- a course whose end date has passed can no longer be bought: silently drop it from the cart
  delete from public.cart_items ci using public.products pp
    where ci.user_id = uid and pp.id = ci.product_id and pp.course_id is not null and not public.course_not_ended(pp.course_id);
  if not exists (select 1 from public.cart_items c join public.products p on p.id = c.product_id
                 where c.user_id = uid and p.is_published) then raise exception 'cart empty'; end if;
  for r in select p.id, p.title, p.stock, p.is_physical, c.qty from public.cart_items c join public.products p on p.id = c.product_id
           where c.user_id = uid and p.is_published for update of p loop
    if r.stock is not null and r.stock < r.qty then raise exception 'out of stock'; end if;
    if r.is_physical then has_phys := true; end if;
  end loop;
  if v_sp ~ '^8801[0-9]{9}$' then v_sp := substr(v_sp, 3); end if;   -- +8801XXXXXXXXX -> 01XXXXXXXXX
  if has_phys then
    if coalesce(trim(p_address),'') = '' then raise exception 'address required'; end if;
    if v_name is null then raise exception 'recipient name required'; end if;
    if v_sp !~ '^01[0-9]{9}$' then raise exception 'valid mobile required'; end if;
    if v_div is null or v_dist is null or v_upz is null then raise exception 'delivery area required'; end if;
  end if;
  select coalesce(sum(p.price * c.qty),0) into sub from public.cart_items c join public.products p on p.id = c.product_id
    where c.user_id = uid and p.is_published;
  if nullif(trim(coalesce(p_promo,'')),'') is not null then
    pct := public.validate_promo(p_promo);
    if pct = 0 then raise exception 'invalid promo'; end if;
    v_code := upper(trim(p_promo));
    disc := round(sub * pct / 100.0, 2);
  end if;
  if has_phys then
    select value into st from public.site_settings where key = 'shipping';
    st := coalesce(st, '{}'::jsonb);
    if (st->>'inside')  ~ '^[0-9]+(\.[0-9]+)?$' then v_inside  := (st->>'inside')::numeric;  end if;
    if (st->>'outside') ~ '^[0-9]+(\.[0-9]+)?$' then v_outside := (st->>'outside')::numeric; end if;
    if (st->>'free_over') ~ '^[0-9]+(\.[0-9]+)?$' then v_free := (st->>'free_over')::numeric; end if;
    v_home := nullif(trim(coalesce(st->>'home_district','')), '');
    v_zone := case when v_home is not null and v_dist = v_home then 'inside' else 'outside' end;
    fee := case v_zone when 'inside' then v_inside else v_outside end;
    if v_free > 0 and (sub - disc) >= v_free then fee := 0; end if;
  end if;
  total := sub - disc + fee;
  if total > 0 and (coalesce(trim(p_trx),'') = '' or p_method not in ('bkash','nagad','rocket','other')) then
    raise exception 'payment info required';
  end if;
  insert into public.orders(user_id, total, status, payment_method, discount, promo_code, shipping_address, shipping_fee, ship_name, ship_phone, ship_zone, ship_division, ship_district, ship_upazila)
    values (uid, total, 'pending', case when total > 0 then p_method end, disc, v_code, nullif(trim(coalesce(p_address,'')),''),
            fee, case when has_phys then v_name end, case when has_phys then v_sp end, case when has_phys then v_zone end,
            case when has_phys then v_div end, case when has_phys then v_dist end, case when has_phys then v_upz end) returning id into oid;
  insert into public.order_items(order_id, product_id, price, qty)
    select oid, p.id, p.price, c.qty from public.cart_items c
    join public.products p on p.id = c.product_id where c.user_id = uid and p.is_published;
  update public.products p set stock = p.stock - c.qty from public.cart_items c
    where c.user_id = uid and c.product_id = p.id and p.stock is not null;
  if v_code is not null then update public.promo_codes pc set used_count = pc.used_count + 1 where pc.code = v_code; end if;
  insert into public.payments(order_id, user_id, amount, method, trx_id, sender_number, status)
    values (oid, uid, total, case when total > 0 then p_method end, nullif(trim(p_trx),''), nullif(trim(p_phone),''), 'pending');
  delete from public.cart_items where user_id = uid;
  if total = 0 then perform public.fulfill_order(oid); end if;
  return oid;
end $$;
revoke execute on function public.checkout(text,text,text,text,text,text,text,text,text,text) from public, anon;
grant execute on function public.checkout(text,text,text,text,text,text,text,text,text,text) to authenticated;

-- store-operation view carries the area too
create or replace view public.orders_ops as
  select o.id, o.user_id, o.status, o.created_at, o.shipping_address, o.ship_name, o.ship_phone, o.ship_zone, o.courier, o.tracking_no,
         o.ship_division, o.ship_district, o.ship_upazila
  from public.orders o where (public.is_mod_up() or public.pgrant('stock'));
grant select on public.orders_ops to authenticated;
