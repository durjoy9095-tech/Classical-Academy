-- =====================================================================
-- Classical Academy — migration 009: Super Admin can GRANT extra permissions (not only switch them off)
-- Run in Supabase SQL Editor AFTER migration_004 and 008. Safe to run again.
--
--  * Only the pairs listed in _perm_grantable() can be granted. Role changes, user suspension, branding/system
--    settings and editing other people's courses can NEVER be granted (they stay Super-Admin / Admin only).
--  * A grant is enforced INSIDE the database: extra RLS policies + the staff functions check pgrant('<perm>').
--  * Only a Super Admin can switch a grant (set_role_permission), and every change is written to the audit log.
-- =====================================================================
create or replace function public._perm_grantable() returns table(perm text, role text) language sql immutable as $$
  select * from (values
    ('payments','moderator'),('payments','teacher'),
    ('enroll','teacher'),('stock','teacher'),
    ('promo','moderator'),('promo','teacher'),
    ('campaign','teacher'),('inbox','teacher'),
    ('support','teacher'),
    ('audit','moderator'),('audit','teacher'),
    ('review','teacher')
  ) as t(perm, role)
$$;

-- grants start switched OFF
insert into public.role_permissions(perm, role, allowed)
  select perm, role, false from public._perm_grantable() on conflict do nothing;

-- has the Super Admin granted this permission to the caller's role?
create or replace function public.pgrant(p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select rp.allowed from public.role_permissions rp
    where rp.perm = p_perm and rp.role = public.auth_role()
      and exists (select 1 from public._perm_grantable() g where g.perm = rp.perm and g.role = rp.role)), false)
$$;
revoke execute on function public.pgrant(text) from public, anon;
grant execute on function public.pgrant(text) to authenticated;

-- Super Admin: switch one permission (default-on ones can be turned off, grantable ones can be turned on)
create or replace function public.set_role_permission(p_perm text, p_role text, p_allowed boolean) returns void
language plpgsql security definer set search_path = public as $$
declare old boolean;
begin
  if not public.is_super() then raise exception 'শুধু সুপার অ্যাডমিন এটি পরিবর্তন করতে পারেন।' using errcode = '42501'; end if;
  if not exists (select 1 from public._perm_defaults() d where d.perm = p_perm and d.role = p_role)
     and not exists (select 1 from public._perm_grantable() g where g.perm = p_perm and g.role = p_role) then
    raise exception 'এই অনুমতিটি পরিবর্তনযোগ্য নয়।' using errcode = '22023';
  end if;
  select allowed into old from public.role_permissions where perm = p_perm and role = p_role;
  insert into public.role_permissions(perm, role, allowed, updated_by, updated_at)
    values (p_perm, p_role, p_allowed, auth.uid(), now())
    on conflict (perm, role) do update set allowed = excluded.allowed, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_log(actor_id, action, table_name, record_id, old_data, new_data)
    values (auth.uid(), 'permission_change', 'role_permissions', p_role || ':' || p_perm,
            jsonb_build_object('allowed', old), jsonb_build_object('allowed', p_allowed));
end $$;

-- Super Admin: back to the defaults (default-on = on, grants = off)
create or replace function public.reset_role_permissions() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super() then raise exception 'শুধু সুপার অ্যাডমিন এটি পরিবর্তন করতে পারেন।' using errcode = '42501'; end if;
  update public.role_permissions rp set allowed = exists (select 1 from public._perm_defaults() d where d.perm = rp.perm and d.role = rp.role),
         updated_by = auth.uid(), updated_at = now()
   where allowed is distinct from exists (select 1 from public._perm_defaults() d where d.perm = rp.perm and d.role = rp.role);
  insert into public.audit_log(actor_id, action, table_name, record_id, new_data)
    values (auth.uid(), 'permission_reset', 'role_permissions', 'all', '{"reset":true}'::jsonb);
end $$;
revoke execute on function public.set_role_permission(text, text, boolean), public.reset_role_permissions() from public, anon;
grant execute on function public.set_role_permission(text, text, boolean), public.reset_role_permissions() to authenticated;

-- ---------------------------------------------------------------- extra (additive) RLS policies
drop policy if exists payments_granted on public.payments;
create policy payments_granted on public.payments for select to authenticated using (public.pgrant('payments'));
drop policy if exists orders_granted on public.orders;
create policy orders_granted on public.orders for select to authenticated using (public.pgrant('payments'));
drop policy if exists order_items_granted on public.order_items;
create policy order_items_granted on public.order_items for select to authenticated using (public.pgrant('payments'));
drop policy if exists enroll_granted on public.enrollments;
create policy enroll_granted on public.enrollments for select to authenticated using (public.pgrant('enroll'));
drop policy if exists trials_granted on public.free_trials;
create policy trials_granted on public.free_trials for select to authenticated using (public.pgrant('enroll'));
drop policy if exists products_granted on public.products;
create policy products_granted on public.products for select to authenticated using (public.pgrant('stock'));
drop policy if exists promo_granted_read on public.promo_codes;
create policy promo_granted_read on public.promo_codes for select to authenticated using (public.pgrant('promo'));
drop policy if exists promo_granted_write on public.promo_codes;
create policy promo_granted_write on public.promo_codes for all to authenticated using (public.pgrant('promo')) with check (public.pgrant('promo'));
drop policy if exists campaigns_granted on public.campaigns;
create policy campaigns_granted on public.campaigns for all to authenticated using (public.pgrant('campaign')) with check (public.pgrant('campaign'));
drop policy if exists inbox_granted on public.inbox_messages;
create policy inbox_granted on public.inbox_messages for all to authenticated using (public.pgrant('inbox')) with check (public.pgrant('inbox'));
drop policy if exists support_granted_read on public.support_requests;
create policy support_granted_read on public.support_requests for select to authenticated using (public.pgrant('support'));
drop policy if exists support_granted_update on public.support_requests;
create policy support_granted_update on public.support_requests for update to authenticated using (public.pgrant('support')) with check (public.pgrant('support'));
drop policy if exists audit_granted on public.audit_log;
create policy audit_granted on public.audit_log for select to authenticated using (public.pgrant('audit'));

-- ---------------------------------------------------------------- staff functions: also allowed with a grant
-- activate_trial: also allowed when the Super Admin has granted 'enroll' to the caller's role
create or replace function public.activate_trial(p_user uuid, p_course uuid, p_days int default 7) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid;
begin
  if not (public.is_mod_up() or public.pgrant('enroll')) then raise exception 'not allowed'; end if;
  if p_days < 1 or p_days > 60 then raise exception 'invalid trial length'; end if;
  if exists(select 1 from public.enrollments where user_id = p_user and course_id = p_course) then raise exception 'already enrolled'; end if;
  update public.free_trials set status = 'revoked' where user_id = p_user and course_id = p_course and status = 'active' and expires_at <= now();
  insert into public.free_trials(user_id, course_id, expires_at, granted_by)
    values (p_user, p_course, now() + make_interval(days => p_days), auth.uid()) returning id into tid;
  insert into public.notifications(user_id, title, body, kind, link)
    values (p_user, 'ফ্রি ট্রায়াল চালু হয়েছে', 'আপনি ' || p_days || ' দিনের ফ্রি ট্রায়াল পেয়েছেন।', 'subscription', '#/course/' || p_course);
  perform public.log_action('trial_activate', 'course', p_course, 'user ' || p_user || ', ' || p_days || ' days');
  return tid;
end $$;

-- revoke_trial: also allowed when the Super Admin has granted 'enroll' to the caller's role
create or replace function public.revoke_trial(p_trial uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_mod_up() or public.pgrant('enroll')) then raise exception 'not allowed'; end if;
  update public.free_trials set status = 'revoked' where id = p_trial;
  perform public.log_action('trial_revoke', 'free_trial', p_trial, null);
end $$;

-- mark_installment: also allowed when the Super Admin has granted 'enroll' to the caller's role
create or replace function public.mark_installment(p_enrollment uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_mod_up() or public.pgrant('enroll')) then raise exception 'not allowed'; end if;
  update public.enrollments set installments_paid = least(installments_paid + 1, installments_total),
    next_due = case when installments_paid + 1 < installments_total then coalesce(next_due, current_date) + 30 else null end
    where id = p_enrollment and installments_total > 0;
  perform public.log_action('installment_paid', 'enrollment', p_enrollment, null);
end $$;

-- staff_enroll: also allowed when the Super Admin has granted 'enroll' to the caller's role
create or replace function public.staff_enroll(p_user uuid, p_course uuid, p_batch uuid default null, p_installments int default 0) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_mod_up() or public.pgrant('enroll')) then raise exception 'not allowed'; end if;
  insert into public.enrollments(user_id, course_id, batch_id, installments_total, installments_paid, next_due)
    values (p_user, p_course, p_batch, greatest(coalesce(p_installments,0),0), case when p_installments > 0 then 1 else 0 end,
            case when p_installments > 1 then current_date + 30 end)
    on conflict (user_id, course_id) do update set batch_id = excluded.batch_id;
  update public.free_trials set status = 'revoked' where user_id = p_user and course_id = p_course and status = 'active';
  insert into public.notifications(user_id, title, body, kind, link)
    values (p_user, 'কোর্সে ভর্তি সম্পন্ন', 'আপনাকে একটি কোর্সে ভর্তি করা হয়েছে।', 'subscription', '#/course/' || p_course);
  perform public.log_action('enroll', 'course', p_course, 'user ' || p_user);
end $$;

-- staff_unenroll: also allowed when the Super Admin has granted 'enroll' to the caller's role
create or replace function public.staff_unenroll(p_enrollment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e public.enrollments;
begin
  if not (public.is_mod_up() or public.pgrant('enroll')) then raise exception 'not allowed'; end if;
  delete from public.enrollments where id = p_enrollment returning * into e;
  if found then perform public.log_action('unenroll', 'course', e.course_id, 'user ' || e.user_id); end if;
end $$;

-- confirm_order: also allowed when the Super Admin has granted 'payments' to the caller's role
create or replace function public.confirm_order(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin_up() or public.pgrant('payments')) then raise exception 'not allowed'; end if;
  perform public.fulfill_order(p_order);
end $$;

-- reject_order: also allowed when the Super Admin has granted 'payments' to the caller's role
create or replace function public.reject_order(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin_up() or public.pgrant('payments')) then raise exception 'not allowed'; end if;
  if exists(select 1 from public.orders where id = p_order and status = 'pending') then
    update public.products p set stock = p.stock + oi.qty from public.order_items oi
      where oi.order_id = p_order and oi.product_id = p.id and p.stock is not null;
    update public.orders set status = 'cancelled' where id = p_order;
    update public.payments set status = 'rejected' where order_id = p_order and status = 'pending';
  end if;
end $$;

-- review_content: also allowed when the Super Admin has granted 'review' to the caller's role
create or replace function public.review_content(p_table text, p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_mod_up() or public.pgrant('review')) then raise exception 'not allowed'; end if;
  if p_table not in ('courses','lessons','exams','books','banners','campaigns') then raise exception 'invalid table'; end if;
  if p_status not in ('approved','rejected','changes_requested','pending') then raise exception 'invalid status'; end if;
  execute format('update public.%I set review_status = $1, review_note = $2 where id = $3', p_table) using p_status, p_note, p_id;
  if p_status = 'rejected' then
    if p_table in ('courses','exams','books') then execute format('update public.%I set is_published = false where id = $1', p_table) using p_id;
    elsif p_table = 'lessons' then update public.lessons set is_published = false where id = p_id;
    elsif p_table = 'banners' then update public.banners set is_active = false where id = p_id; end if;
  end if;
  perform public.log_action('review_' || p_status, p_table, p_id, p_note);
end $$;

-- set_published: also allowed when the Super Admin has granted 'review' to the caller's role
create or replace function public.set_published(p_table text, p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_mod_up() or public.pgrant('review')) then raise exception 'not allowed'; end if;
  if p_table in ('courses','exams','books','announcements','products') then
    if p_table = 'products' and not public.is_admin_up() then raise exception 'not allowed'; end if;
    execute format('update public.%I set is_published = $1 where id = $2', p_table) using p_on, p_id;
  elsif p_table = 'lessons' then update public.lessons set is_published = p_on where id = p_id;
  elsif p_table = 'banners' then update public.banners set is_active = p_on where id = p_id;
  else raise exception 'invalid table'; end if;
  perform public.log_action(case when p_on then 'publish' else 'unpublish' end, p_table, p_id, null);
end $$;

-- send_campaign: also allowed when the Super Admin has granted 'campaign' to the caller's role
create or replace function public.send_campaign(p_campaign uuid) returns int
language plpgsql security definer set search_path = public as $$
declare c public.campaigns; n int;
begin
  if not (public.is_mod_up() or public.pgrant('campaign')) then raise exception 'not allowed'; end if;
  select * into c from public.campaigns where id = p_campaign for update;
  if not found then raise exception 'not found'; end if;
  if c.review_status <> 'approved' then raise exception 'campaign not approved'; end if;
  if c.sent_at is not null then raise exception 'already sent'; end if;
  insert into public.notifications(user_id, title, body, kind)
    select p.id, c.title, c.body, 'campaign' from public.profiles p
    where p.role = 'student' and p.status = 'active' and (c.audience = 'all' or p.class_level = c.class_level);
  get diagnostics n = row_count;
  update public.campaigns set sent_at = now(), sent_count = n where id = p_campaign;
  perform public.log_action('campaign_sent', 'campaign', p_campaign, n || ' recipients');
  return n;
end $$;

-- send_notification: also allowed when the Super Admin has granted 'inbox' to the caller's role
create or replace function public.send_notification(p_user uuid, p_title text, p_body text, p_link text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_mod_up() or public.pgrant('inbox')) then raise exception 'not allowed'; end if;
  insert into public.notifications(user_id, title, body, kind, link) values (p_user, p_title, p_body, 'staff', p_link);
  perform public.log_action('notify', 'user', p_user, p_title);
end $$;

-- set_order_status: also allowed when the Super Admin has granted 'stock' to the caller's role
create or replace function public.set_order_status(p_order uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_mod_up() or public.pgrant('stock')) then raise exception 'not allowed'; end if;
  if p_status not in ('processing','shipped','delivered') then raise exception 'not allowed'; end if;
  update public.orders set status = p_status where id = p_order and status in ('paid','processing','shipped');
  perform public.log_action('order_status', 'order', p_order, p_status);
end $$;

-- set_stock: also allowed when the Super Admin has granted 'stock' to the caller's role
create or replace function public.set_stock(p_product uuid, p_stock int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_mod_up() or public.pgrant('stock')) then raise exception 'not allowed'; end if;
  if p_stock is not null and p_stock < 0 then raise exception 'invalid stock'; end if;
  update public.products set stock = p_stock where id = p_product;
  perform public.log_action('stock', 'product', p_product, coalesce(p_stock::text, 'unlimited'));
end $$;

-- store-operation views (used by the "স্টক ও অর্ডার অবস্থা" page): also open when 'stock' is granted
create or replace view public.orders_ops as
  select o.id, o.user_id, o.status, o.created_at, o.shipping_address
  from public.orders o where (public.is_mod_up() or public.pgrant('stock'));
create or replace view public.order_items_ops as
  select oi.order_id, p.title as product_title, oi.qty, p.is_physical
  from public.order_items oi join public.products p on p.id = oi.product_id where (public.is_mod_up() or public.pgrant('stock'));
