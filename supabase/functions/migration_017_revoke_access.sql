-- Migration 017: অ্যাক্সেস প্রত্যাহার — ভুল করে কাউকে কোর্স/বই/ফাইল দিয়ে ফেললে একজন শিক্ষার্থীর কাছ থেকে সব বা বাছাই করা অ্যাক্সেস সরানো
-- শুধু অ্যাডমিন/সুপার অ্যাডমিন। অর্ডারের রেকর্ড মোছা হয় না — অবস্থা "প্রত্যাহার" হয় (হিসাব ও ইতিহাস থাকে)। Safe to run more than once.
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('pending','paid','processing','shipped','delivered','cancelled','revoked'));

create or replace function public.admin_revoke_access(p_user uuid, p_kind text, p_id uuid default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_en int := 0; n_tr int := 0; n_or int := 0; n_skip int := 0; o record; note text := nullif(left(trim(coalesce(p_note,'')), 200), '');
begin
  if not public.is_admin_up() then raise exception 'not allowed'; end if;
  if p_kind not in ('enrollment','trial','order','all') then raise exception 'bad kind'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'user not found'; end if;

  if p_kind = 'enrollment' then
    delete from public.enrollments where id = p_id and user_id = p_user; get diagnostics n_en = row_count;
  elsif p_kind = 'trial' then
    update public.free_trials set status = 'revoked' where id = p_id and user_id = p_user and status = 'active'; get diagnostics n_tr = row_count;
  elsif p_kind = 'order' then
    update public.orders set status = 'revoked' where id = p_id and user_id = p_user and status in ('paid','processing','shipped','delivered'); get diagnostics n_or = row_count;
    if n_or > 0 then   -- also take back the course the order had unlocked
      delete from public.enrollments e where e.user_id = p_user and e.course_id in
        (select pr.course_id from public.order_items oi join public.products pr on pr.id = oi.product_id where oi.order_id = p_id and pr.course_id is not null);
      get diagnostics n_en = row_count;
    end if;
  else  -- everything digital: all enrolments, all active trials, every paid/free order (orders that contain a printed book are left alone)
    delete from public.enrollments where user_id = p_user; get diagnostics n_en = row_count;
    update public.free_trials set status = 'revoked' where user_id = p_user and status = 'active'; get diagnostics n_tr = row_count;
    for o in select id from public.orders where user_id = p_user and status in ('paid','processing','shipped','delivered') loop
      if exists (select 1 from public.order_items oi join public.products pr on pr.id = oi.product_id where oi.order_id = o.id and pr.is_physical) then
        n_skip := n_skip + 1;
      else
        update public.orders set status = 'revoked' where id = o.id; n_or := n_or + 1;
      end if;
    end loop;
  end if;
  perform public.log_action('revoke_access', 'user', p_user, p_kind || ': courses=' || n_en || ' trials=' || n_tr || ' orders=' || n_or || coalesce(' — ' || note, ''));
  return jsonb_build_object('enrollments', n_en, 'trials', n_tr, 'orders', n_or, 'skipped_printed', n_skip);
end $$;
revoke execute on function public.admin_revoke_access(uuid, text, uuid, text) from public, anon;
grant execute on function public.admin_revoke_access(uuid, text, uuid, text) to authenticated;
