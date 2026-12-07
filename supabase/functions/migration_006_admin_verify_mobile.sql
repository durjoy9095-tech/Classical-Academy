-- =====================================================================
-- Classical Academy — migration 006: admin can verify a student's mobile by hand
-- (for students who have no Telegram). Run in Supabase SQL Editor after migration_005. Safe to run again.
--   * Only admin / super admin (is_admin_up) can call it. Every use is written to the audit log with the
--     method and note the admin entered.
--   * Works on students only, only when the profile has a mobile number, and never when the number is already
--     verified on another account.
-- =====================================================================
create or replace function public.admin_set_mobile_verified(p_user uuid, p_verified boolean, p_method text default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t record;
begin
  if not public.is_admin_up() then raise exception 'শুধু অ্যাডমিন এটি করতে পারেন।' using errcode = '42501'; end if;
  select id, role, mobile, mobile_verified into t from public.profiles where id = p_user;
  if not found then raise exception 'ব্যবহারকারী পাওয়া যায়নি।'; end if;
  if t.role <> 'student' then raise exception 'শুধু শিক্ষার্থীর নম্বর যাচাই করা যায়।'; end if;
  if p_verified then
    if coalesce(t.mobile, '') = '' then raise exception 'প্রোফাইলে মোবাইল নম্বর নেই।'; end if;
    if exists (select 1 from public.profiles where mobile = t.mobile and mobile_verified and id <> p_user) then
      raise exception 'এই নম্বরটি অন্য একটি অ্যাকাউন্টে আগেই যাচাই করা আছে।';
    end if;
  end if;
  update public.profiles set mobile_verified = p_verified where id = p_user;
  insert into public.audit_log(actor_id, action, table_name, record_id, old_data, new_data)
    values (auth.uid(), case when p_verified then 'mobile_verified_by_admin' else 'mobile_unverified_by_admin' end, 'profiles', p_user::text,
            jsonb_build_object('mobile_verified', t.mobile_verified, 'mobile', t.mobile),
            jsonb_build_object('mobile_verified', p_verified, 'method', left(coalesce(p_method, ''), 60), 'note', left(coalesce(p_note, ''), 300)));
end $$;
revoke execute on function public.admin_set_mobile_verified(uuid, boolean, text, text) from public, anon;
grant execute on function public.admin_set_mobile_verified(uuid, boolean, text, text) to authenticated;
