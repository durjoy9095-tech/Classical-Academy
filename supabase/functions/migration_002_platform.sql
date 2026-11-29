-- =====================================================================
-- Classical Academy - migration 002 (additive)
-- Run AFTER supabase/schema.sql (SQL Editor -> paste -> Run). Safe to re-run.
-- If you ever re-run schema.sql (it resets all policies), re-run this file afterwards.
-- Adds: moderator/teacher tooling, free trials, inbox & notifications, reports,
-- audit log, marketing, promo codes, stock, reviews, AI history, menus, FAQ, etc.
-- Nothing from schema.sql is dropped; changed functions keep their old behaviour.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. NEW COLUMNS ON EXISTING TABLES
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists mobile_verified boolean not null default false;
alter table public.profiles add column if not exists status text not null default 'active';
alter table public.profiles add column if not exists referral_code text;
alter table public.profiles add column if not exists updated_at timestamptz not null default now();
update public.profiles set referral_code = substr(md5(id::text || 'ca'), 1, 8) where referral_code is null;
create unique index if not exists uq_profiles_referral on public.profiles(referral_code);
do $$ begin
  alter table public.profiles add constraint profiles_status_check check (status in ('active','suspended'));
exception when duplicate_object then null; end $$;

alter table public.courses add column if not exists discount_percent int not null default 0;
alter table public.courses add column if not exists duration_text text;
alter table public.courses add column if not exists objectives jsonb not null default '[]'::jsonb;
alter table public.courses add column if not exists review_status text not null default 'approved';
alter table public.courses add column if not exists review_note text;
do $$ begin
  alter table public.courses add constraint courses_discount_check check (discount_percent between 0 and 90);
exception when duplicate_object then null; end $$;

alter table public.lessons add column if not exists section text;
alter table public.lessons add column if not exists file_path text;
alter table public.lessons add column if not exists is_published boolean not null default true;
alter table public.lessons add column if not exists review_status text not null default 'approved';
alter table public.lessons add column if not exists review_note text;
alter table public.lessons drop constraint if exists lessons_kind_check;
alter table public.lessons add constraint lessons_kind_check
  check (kind in ('video','live','note','pdf','slides','qbank'));

alter table public.exams add column if not exists randomize boolean not null default false;
alter table public.exams add column if not exists review_status text not null default 'approved';
alter table public.exams add column if not exists review_note text;
alter table public.books add column if not exists review_status text not null default 'approved';
alter table public.books add column if not exists review_note text;

create table if not exists public.product_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  position int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.products add column if not exists stock int;
alter table public.products add column if not exists is_physical boolean not null default false;
alter table public.products add column if not exists category_id uuid references public.product_categories(id) on delete set null;
do $$ begin
  alter table public.products add constraint products_stock_check check (stock is null or stock >= 0);
exception when duplicate_object then null; end $$;

alter table public.orders add column if not exists discount numeric(10,2) not null default 0;
alter table public.orders add column if not exists promo_code text;
alter table public.orders add column if not exists shipping_address text;
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('pending','paid','processing','shipped','delivered','cancelled'));

alter table public.support_requests add column if not exists priority text not null default 'normal';
alter table public.support_requests add column if not exists assigned_to uuid references public.profiles(id) on delete set null;
alter table public.support_requests add column if not exists escalated boolean not null default false;
alter table public.support_requests add column if not exists class_level int;
alter table public.support_requests add column if not exists subject_id uuid references public.subjects(id) on delete set null;
alter table public.support_requests add column if not exists image_path text;
alter table public.support_requests add column if not exists updated_at timestamptz not null default now();
do $$ begin
  alter table public.support_requests add constraint support_priority_check check (priority in ('low','normal','high','urgent'));
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 2. NEW TABLES
-- ---------------------------------------------------------------------
create table if not exists public.batches (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  name text not null,
  starts_on date,
  created_at timestamptz not null default now()
);
alter table public.enrollments add column if not exists batch_id uuid references public.batches(id) on delete set null;
alter table public.enrollments add column if not exists installments_total int not null default 0;
alter table public.enrollments add column if not exists installments_paid int not null default 0;
alter table public.enrollments add column if not exists next_due date;

create table if not exists public.free_trials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'active' check (status in ('active','revoked')),
  granted_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists uq_trial_active on public.free_trials(user_id, course_id) where status = 'active';

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text,
  kind text not null default 'general',
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_notif_user on public.notifications(user_id, created_at desc);

create table if not exists public.inbox_messages (       -- "One Way Inbox": staff -> students
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  audience text not null default 'all' check (audience in ('all','class','user')),
  class_level int check (class_level between 6 and 10),
  user_id uuid references public.profiles(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.inbox_reads (
  user_id uuid not null references public.profiles(id) on delete cascade,
  message_id uuid not null references public.inbox_messages(id) on delete cascade,
  primary key (user_id, message_id)
);

create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles(id) on delete set null default auth.uid(),
  kind text not null default 'incorrect_content'
    check (kind in ('incorrect_content','spam','inappropriate','comment','student','suspicious_account','error','other')),
  target_type text,
  target_id uuid,
  target_label text,
  reason text not null,
  status text not null default 'open' check (status in ('open','resolved','dismissed','escalated')),
  handled_by uuid references public.profiles(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null default auth.uid(),
  action text not null,
  target_type text,
  target_id uuid,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists idx_modact_created on public.moderation_actions(created_at desc);

create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  action text not null,
  table_name text,
  record_id text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_created on public.audit_log(created_at desc);

create table if not exists public.question_bank (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  subject_id uuid references public.subjects(id) on delete set null,
  class_level int check (class_level between 6 and 10),
  kind text not null default 'mcq' check (kind in ('mcq','written')),
  body text not null,
  options jsonb,
  correct_index int,
  marks numeric not null default 1,
  created_at timestamptz not null default now()
);

create table if not exists public.course_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  comment text,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, course_id)
);

create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  menu text not null check (menu in ('website','student')),
  label text not null,
  path text not null,
  position int not null default 0,
  visible boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.faqs (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'faq' check (kind in ('faq','help')),
  question text not null,
  answer text not null,
  position int not null default 0,
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.feedbacks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null default auth.uid(),
  message text not null,
  rating int check (rating between 1 and 5),
  created_at timestamptz not null default now()
);
create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(code)),
  percent int not null check (percent between 1 and 100),
  max_uses int,
  used_count int not null default 0,
  expires_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.banners (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  image_url text,
  link text,
  position int not null default 0,
  is_active boolean not null default false,
  review_status text not null default 'pending',
  review_note text,
  created_at timestamptz not null default now()
);
create table if not exists public.campaigns (             -- notification campaigns
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  audience text not null default 'all' check (audience in ('all','class')),
  class_level int check (class_level between 6 and 10),
  review_status text not null default 'pending',
  review_note text,
  sent_count int not null default 0,
  sent_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  referred_id uuid not null unique references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  role text not null check (role in ('user','assistant')),
  content text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_ai_user on public.ai_messages(user_id, created_at);

alter table public.course_reviews enable row level security;
alter table public.product_categories enable row level security;
alter table public.batches enable row level security;
alter table public.free_trials enable row level security;
alter table public.notifications enable row level security;
alter table public.inbox_messages enable row level security;
alter table public.inbox_reads enable row level security;
alter table public.content_reports enable row level security;
alter table public.moderation_actions enable row level security;
alter table public.audit_log enable row level security;
alter table public.question_bank enable row level security;
alter table public.menu_items enable row level security;
alter table public.faqs enable row level security;
alter table public.feedbacks enable row level security;
alter table public.promo_codes enable row level security;
alter table public.banners enable row level security;
alter table public.campaigns enable row level security;
alter table public.referrals enable row level security;
alter table public.ai_messages enable row level security;

-- ---------------------------------------------------------------------
-- 3. FUNCTIONS (replacements keep earlier behaviour and add new rules)
-- ---------------------------------------------------------------------
create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select status = 'active' from public.profiles where id = auth.uid()), false) $$;

-- course access: staff, enrolled, or an unexpired free trial (suspended users get nothing)
create or replace function public.has_course_access(cid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select public.is_staff() or (public.is_active_user() and (
     exists(select 1 from public.enrollments e join public.courses c on c.id = e.course_id
            where e.course_id = cid and e.user_id = auth.uid() and c.is_published)
     or exists(select 1 from public.free_trials t join public.courses c on c.id = t.course_id
            where t.course_id = cid and t.user_id = auth.uid() and t.status = 'active'
              and t.expires_at > now() and c.is_published))) $$;

-- sign-up trigger: same as before + referral code from metadata
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  uname text := lower(nullif(m->>'username',''));
  cl int; gr text; refp uuid;
begin
  if uname is null or uname !~ '^[a-z0-9_]{3,30}$'
     or exists(select 1 from public.profiles where username = uname) then
    uname := 'user_' || substr(replace(new.id::text,'-',''),1,10);
  end if;
  begin cl := nullif(m->>'class_level','')::int; exception when others then cl := null; end;
  if cl is not null and cl not between 6 and 10 then cl := null; end if;
  gr := nullif(m->>'group_name','');
  if gr is not null and (cl is null or cl < 9 or gr not in ('science','humanities','business')) then gr := null; end if;
  insert into public.profiles(id, full_name, username, email, mobile, class_level, group_name, avatar_url, referral_code)
  values (new.id,
          coalesce(nullif(m->>'full_name',''), nullif(m->>'name',''), split_part(new.email,'@',1)),
          uname, new.email, nullif(m->>'mobile',''), cl, gr,
          coalesce(m->>'avatar_url', m->>'picture'),
          substr(md5(new.id::text || 'ca'), 1, 8));
  if nullif(m->>'ref','') is not null then
    select id into refp from public.profiles where referral_code = lower(m->>'ref') and id <> new.id;
    if refp is not null then insert into public.referrals(referrer_id, referred_id) values (refp, new.id) on conflict do nothing; end if;
  end if;
  return new;
end $$;

-- profile guard: roles/status only by authorised staff; mobile_verified cannot be self-set
create or replace function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    if new.role is distinct from old.role and not public.is_super() then
      raise exception 'role change not allowed';
    end if;
    if new.id is distinct from old.id then raise exception 'id is immutable'; end if;
    if not public.is_admin_up() then
      new.email := old.email;
      new.status := old.status;
      new.referral_code := old.referral_code;
      new.mobile_verified := old.mobile_verified;
      if new.mobile is distinct from old.mobile then new.mobile_verified := false; end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- mobile verified through Supabase phone OTP -> mirror onto the profile
create or replace function public.sync_phone_verified() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.phone_confirmed_at is not null and new.phone is not null
     and (old.phone_confirmed_at is distinct from new.phone_confirmed_at or old.phone is distinct from new.phone) then
    update public.profiles set mobile = '0' || right(new.phone, 10), mobile_verified = true where id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists on_auth_phone_verified on auth.users;
create trigger on_auth_phone_verified after update on auth.users
  for each row execute function public.sync_phone_verified();

-- paid courses -> store product at the DISCOUNTED price
create or replace function public.sync_course_product() returns trigger
language plpgsql security definer set search_path = public as $$
declare eff numeric(10,2) := round(new.price * (100 - coalesce(new.discount_percent,0)) / 100.0, 2);
begin
  if new.price > 0 then
    insert into public.products(title, description, kind, price, image_url, course_id, is_published)
    values (new.title, new.description, 'course', eff, new.thumbnail_url, new.id, new.is_published)
    on conflict (course_id) do update set title = excluded.title, description = excluded.description,
      price = excluded.price, image_url = excluded.image_url, is_published = excluded.is_published;
  else
    update public.products set is_published = false where course_id = new.id;
  end if;
  return new;
end $$;

-- ---- audit triggers ------------------------------------------------
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log(actor_id, action, table_name, record_id, old_data, new_data)
  values (auth.uid(), tg_op, tg_table_name,
          coalesce((to_jsonb(new)->>'id'), (to_jsonb(new)->>'key')),
          case when tg_op = 'INSERT' then null else to_jsonb(old) end, to_jsonb(new));
  return null;
end $$;

create or replace function public.audit_profile_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role or new.status is distinct from old.status then
    insert into public.audit_log(actor_id, action, table_name, record_id, old_data, new_data)
    values (auth.uid(), 'ROLE_OR_STATUS', 'profiles', new.id::text,
            jsonb_build_object('role', old.role, 'status', old.status),
            jsonb_build_object('role', new.role, 'status', new.status));
  end if;
  return null;
end $$;
drop trigger if exists trg_audit_profiles on public.profiles;
create trigger trg_audit_profiles after update on public.profiles for each row execute function public.audit_profile_role();
drop trigger if exists trg_audit_settings on public.site_settings;
create trigger trg_audit_settings after insert or update on public.site_settings for each row execute function public.audit_row();
drop trigger if exists trg_audit_promo on public.promo_codes;
create trigger trg_audit_promo after insert or update or delete on public.promo_codes for each row execute function public.audit_row();

-- ---- automatic notifications --------------------------------------
create or replace function public.notify_order_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    insert into public.notifications(user_id, title, body, kind, link)
    values (new.user_id, 'অর্ডারের অবস্থা হালনাগাদ',
      case new.status when 'paid' then 'আপনার পেমেন্ট যাচাই হয়েছে।' when 'cancelled' then 'আপনার অর্ডারটি বাতিল হয়েছে।'
        when 'processing' then 'আপনার অর্ডার প্রস্তুত হচ্ছে।' when 'shipped' then 'আপনার অর্ডার পাঠানো হয়েছে।'
        when 'delivered' then 'আপনার অর্ডার পৌঁছে গেছে।' else 'অর্ডারের অবস্থা পরিবর্তিত হয়েছে।' end,
      'order', '#/order/' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists trg_notify_order on public.orders;
create trigger trg_notify_order after update on public.orders for each row execute function public.notify_order_status();

create or replace function public.notify_support_reply() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.reply is not null and new.reply is distinct from old.reply then
    insert into public.notifications(user_id, title, body, kind, link)
    values (new.user_id, case when new.kind = 'doubt' then 'আপনার ডাউটের উত্তর এসেছে' else 'সাপোর্টের উত্তর এসেছে' end,
            left(new.subject, 120), 'support', case when new.kind = 'doubt' then '#/profile/doubt' else '#/profile/support' end);
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_notify_support on public.support_requests;
create trigger trg_notify_support before update on public.support_requests for each row execute function public.notify_support_reply();

create or replace function public.notify_exam_graded() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'graded' and old.status is distinct from 'graded' then
    insert into public.notifications(user_id, title, body, kind, link)
    values (new.user_id, 'পরীক্ষার ফল প্রকাশিত', 'আপনার পরীক্ষার ফলাফল দেখুন।', 'exam', '#/result/' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists trg_notify_graded on public.exam_attempts;
create trigger trg_notify_graded after update on public.exam_attempts for each row execute function public.notify_exam_graded();

-- ---- staff RPCs (every sensitive action is logged) ------------------
create or replace function public.log_action(p_action text, p_type text, p_target uuid, p_note text) returns void
language sql security definer set search_path = public as
$$ insert into public.moderation_actions(actor_id, action, target_type, target_id, note) values (auth.uid(), p_action, p_type, p_target, p_note) $$;

create or replace function public.send_notification(p_user uuid, p_title text, p_body text, p_link text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_up() then raise exception 'not allowed'; end if;
  insert into public.notifications(user_id, title, body, kind, link) values (p_user, p_title, p_body, 'staff', p_link);
  perform public.log_action('notify', 'user', p_user, p_title);
end $$;

create or replace function public.activate_trial(p_user uuid, p_course uuid, p_days int default 7) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid;
begin
  if not public.is_mod_up() then raise exception 'not allowed'; end if;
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

create or replace function public.revoke_trial(p_trial uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_up() then raise exception 'not allowed'; end if;
  update public.free_trials set status = 'revoked' where id = p_trial;
  perform public.log_action('trial_revoke', 'free_trial', p_trial, null);
end $$;

create or replace function public.staff_enroll(p_user uuid, p_course uuid, p_batch uuid default null, p_installments int default 0) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_up() then raise exception 'not allowed'; end if;
  insert into public.enrollments(user_id, course_id, batch_id, installments_total, installments_paid, next_due)
    values (p_user, p_course, p_batch, greatest(coalesce(p_installments,0),0), case when p_installments > 0 then 1 else 0 end,
            case when p_installments > 1 then current_date + 30 end)
    on conflict (user_id, course_id) do update set batch_id = excluded.batch_id;
  update public.free_trials set status = 'revoked' where user_id = p_user and course_id = p_course and status = 'active';
  insert into public.notifications(user_id, title, body, kind, link)
    values (p_user, 'কোর্সে ভর্তি সম্পন্ন', 'আপনাকে একটি কোর্সে ভর্তি করা হয়েছে।', 'subscription', '#/course/' || p_course);
  perform public.log_action('enroll', 'course', p_course, 'user ' || p_user);
end $$;

create or replace function public.staff_unenroll(p_enrollment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e public.enrollments;
begin
  if not public.is_mod_up() then raise exception 'not allowed'; end if;
  delete from public.enrollments where id = p_enrollment returning * into e;
  if found then perform public.log_action('unenroll', 'course', e.course_id, 'user ' || e.user_id); end if;
end $$;

create or replace function public.mark_installment(p_enrollment uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_up() then raise exception 'not allowed'; end if;
  update public.enrollments set installments_paid = least(installments_paid + 1, installments_total),
    next_due = case when installments_paid + 1 < installments_total then coalesce(next_due, current_date) + 30 else null end
    where id = p_enrollment and installments_total > 0;
  perform public.log_action('installment_paid', 'enrollment', p_enrollment, null);
end $$;

create or replace function public.review_content(p_table text, p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_up() then raise exception 'not allowed'; end if;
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

create or replace function public.set_published(p_table text, p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_up() then raise exception 'not allowed'; end if;
  if p_table in ('courses','exams','books','announcements','products') then
    if p_table = 'products' and not public.is_admin_up() then raise exception 'not allowed'; end if;
    execute format('update public.%I set is_published = $1 where id = $2', p_table) using p_on, p_id;
  elsif p_table = 'lessons' then update public.lessons set is_published = p_on where id = p_id;
  elsif p_table = 'banners' then update public.banners set is_active = p_on where id = p_id;
  else raise exception 'invalid table'; end if;
  perform public.log_action(case when p_on then 'publish' else 'unpublish' end, p_table, p_id, null);
end $$;

create or replace function public.warn_user(p_user uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_up() then raise exception 'not allowed'; end if;
  insert into public.notifications(user_id, title, body, kind) values (p_user, 'সতর্কতা', left(p_note, 300), 'warning');
  perform public.log_action('warning', 'user', p_user, p_note);
end $$;

create or replace function public.set_user_status(p_user uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare r text;
begin
  if not public.is_admin_up() then raise exception 'not allowed'; end if;
  if p_status not in ('active','suspended') then raise exception 'invalid status'; end if;
  select role into r from public.profiles where id = p_user;
  if r in ('super_admin','admin') and not public.is_super() then raise exception 'not allowed'; end if;
  update public.profiles set status = p_status where id = p_user;
  perform public.log_action('status_' || p_status, 'user', p_user, null);
end $$;

create or replace function public.send_campaign(p_campaign uuid) returns int
language plpgsql security definer set search_path = public as $$
declare c public.campaigns; n int;
begin
  if not public.is_mod_up() then raise exception 'not allowed'; end if;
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

create or replace function public.set_stock(p_product uuid, p_stock int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_up() then raise exception 'not allowed'; end if;
  if p_stock is not null and p_stock < 0 then raise exception 'invalid stock'; end if;
  update public.products set stock = p_stock where id = p_product;
  perform public.log_action('stock', 'product', p_product, coalesce(p_stock::text, 'unlimited'));
end $$;

create or replace function public.set_order_status(p_order uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_up() then raise exception 'not allowed'; end if;
  if p_status not in ('processing','shipped','delivered') then raise exception 'not allowed'; end if;
  update public.orders set status = p_status where id = p_order and status in ('paid','processing','shipped');
  perform public.log_action('order_status', 'order', p_order, p_status);
end $$;

create or replace function public.validate_promo(p_code text) returns int
language plpgsql stable security definer set search_path = public as $$
declare pc public.promo_codes;
begin
  select * into pc from public.promo_codes where code = upper(trim(p_code)) and active
     and (expires_at is null or expires_at > now()) and (max_uses is null or used_count < max_uses);
  if not found then return 0; end if;
  return pc.percent;
end $$;

-- checkout: previous behaviour + promo code, stock check, physical-item address
drop function if exists public.checkout(text, text, text);
create or replace function public.checkout(p_method text, p_trx text, p_phone text, p_promo text default null, p_address text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); oid uuid; sub numeric; total numeric; pct int := 0; disc numeric := 0; v_code text; r record;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if not public.is_active_user() then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.cart_items c join public.products p on p.id = c.product_id
                 where c.user_id = uid and p.is_published) then raise exception 'cart empty'; end if;
  for r in select p.id, p.title, p.stock, p.is_physical, c.qty from public.cart_items c join public.products p on p.id = c.product_id
           where c.user_id = uid and p.is_published for update of p loop
    if r.stock is not null and r.stock < r.qty then raise exception 'out of stock'; end if;
    if r.is_physical and coalesce(trim(p_address),'') = '' then raise exception 'address required'; end if;
  end loop;
  select coalesce(sum(p.price * c.qty),0) into sub from public.cart_items c join public.products p on p.id = c.product_id
    where c.user_id = uid and p.is_published;
  if nullif(trim(coalesce(p_promo,'')),'') is not null then
    pct := public.validate_promo(p_promo);
    if pct = 0 then raise exception 'invalid promo'; end if;
    v_code := upper(trim(p_promo));
    disc := round(sub * pct / 100.0, 2);
  end if;
  total := sub - disc;
  if total > 0 and (coalesce(trim(p_trx),'') = '' or p_method not in ('bkash','nagad','rocket','other')) then
    raise exception 'payment info required';
  end if;
  insert into public.orders(user_id, total, status, payment_method, discount, promo_code, shipping_address)
    values (uid, total, 'pending', case when total > 0 then p_method end, disc, v_code, nullif(trim(coalesce(p_address,'')),'')) returning id into oid;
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

create or replace function public.reject_order(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin_up() then raise exception 'not allowed'; end if;
  if exists(select 1 from public.orders where id = p_order and status = 'pending') then
    update public.products p set stock = p.stock + oi.qty from public.order_items oi
      where oi.order_id = p_order and oi.product_id = p.id and p.stock is not null;
    update public.orders set status = 'cancelled' where id = p_order;
    update public.payments set status = 'rejected' where order_id = p_order and status = 'pending';
  end if;
end $$;

-- Operational views for moderators: no prices, no payment data
create or replace view public.orders_ops as
  select o.id, o.user_id, o.status, o.created_at, o.shipping_address
  from public.orders o where public.is_mod_up();
create or replace view public.order_items_ops as
  select oi.order_id, p.title as product_title, oi.qty, p.is_physical
  from public.order_items oi join public.products p on p.id = oi.product_id where public.is_mod_up();

-- ---------------------------------------------------------------------
-- 4. POLICIES (new tables + the few existing ones that must change)
-- ---------------------------------------------------------------------
-- settings: drafts (key ending _draft) are Super Admin only
drop policy if exists settings_read on public.site_settings;
create policy settings_read on public.site_settings for select to anon, authenticated
  using (key not like '%\_draft' or public.is_super());

-- lessons: unpublished lessons only visible to staff
drop policy if exists lessons_read on public.lessons;
create policy lessons_read on public.lessons for select to authenticated
  using (public.is_staff() or (is_published and (public.has_course_access(course_id)
         or (is_preview and exists(select 1 from public.courses c where c.id = course_id and c.is_published)))));

-- moderators can see (not edit) the full catalogue for store operations
drop policy if exists products_mod_read on public.products;
create policy products_mod_read on public.products for select to authenticated using (public.is_mod_up());

-- moderators can read enrollments for student-enrollment management
drop policy if exists enroll_mod_read on public.enrollments;
create policy enroll_mod_read on public.enrollments for select to authenticated using (public.is_mod_up());

-- teachers: read doubts' attachments etc. handled in storage section
drop policy if exists categories_read on public.product_categories;
create policy categories_read on public.product_categories for select to authenticated using (true);
drop policy if exists categories_write on public.product_categories;
create policy categories_write on public.product_categories for all to authenticated using (public.is_admin_up()) with check (public.is_admin_up());

drop policy if exists batches_read on public.batches;
create policy batches_read on public.batches for select to authenticated using (public.is_staff());
drop policy if exists batches_write on public.batches;
create policy batches_write on public.batches for all to authenticated
  using (public.is_admin_up() or public.teaches_course(course_id)) with check (public.is_admin_up() or public.teaches_course(course_id));

drop policy if exists trials_read on public.free_trials;
create policy trials_read on public.free_trials for select to authenticated using (user_id = auth.uid() or public.is_mod_up());

drop policy if exists notif_own_read on public.notifications;
create policy notif_own_read on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists notif_own_update on public.notifications;
create policy notif_own_update on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists notif_own_delete on public.notifications;
create policy notif_own_delete on public.notifications for delete to authenticated using (user_id = auth.uid());

drop policy if exists inbox_read on public.inbox_messages;
create policy inbox_read on public.inbox_messages for select to authenticated using (
  public.is_staff() or audience = 'all' or user_id = auth.uid()
  or (audience = 'class' and class_level = (select class_level from public.profiles where id = auth.uid())));
drop policy if exists inbox_write on public.inbox_messages;
create policy inbox_write on public.inbox_messages for all to authenticated using (public.is_mod_up()) with check (public.is_mod_up());
drop policy if exists inbox_reads_own on public.inbox_reads;
create policy inbox_reads_own on public.inbox_reads for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists reports_insert on public.content_reports;
create policy reports_insert on public.content_reports for insert to authenticated
  with check (reporter_id = auth.uid() and status = 'open' and handled_by is null);
drop policy if exists reports_read on public.content_reports;
create policy reports_read on public.content_reports for select to authenticated using (reporter_id = auth.uid() or public.is_mod_up());
drop policy if exists reports_update on public.content_reports;
create policy reports_update on public.content_reports for update to authenticated using (public.is_mod_up()) with check (public.is_mod_up());

drop policy if exists modact_read on public.moderation_actions;
create policy modact_read on public.moderation_actions for select to authenticated using (public.is_mod_up() or actor_id = auth.uid());
drop policy if exists modact_insert on public.moderation_actions;
create policy modact_insert on public.moderation_actions for insert to authenticated with check (public.is_staff() and actor_id = auth.uid());

drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated using (public.is_admin_up());

drop policy if exists qbank_read on public.question_bank;
create policy qbank_read on public.question_bank for select to authenticated using (public.is_staff() and (owner_id = auth.uid() or public.is_admin_up()));
drop policy if exists qbank_write on public.question_bank;
create policy qbank_write on public.question_bank for all to authenticated
  using (public.is_staff() and (owner_id = auth.uid() or public.is_admin_up()))
  with check (public.is_staff() and (owner_id = auth.uid() or public.is_admin_up()));

drop policy if exists reviews_read on public.course_reviews;
create policy reviews_read on public.course_reviews for select to authenticated using (not hidden or user_id = auth.uid() or public.is_mod_up());
drop policy if exists reviews_insert on public.course_reviews;
create policy reviews_insert on public.course_reviews for insert to authenticated
  with check (user_id = auth.uid() and not hidden and exists(select 1 from public.enrollments e where e.user_id = auth.uid() and e.course_id = course_reviews.course_id));
drop policy if exists reviews_update_own on public.course_reviews;
create policy reviews_update_own on public.course_reviews for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and not hidden);
drop policy if exists reviews_mod on public.course_reviews;
create policy reviews_mod on public.course_reviews for all to authenticated using (public.is_mod_up()) with check (public.is_mod_up());
drop policy if exists reviews_delete_own on public.course_reviews;
create policy reviews_delete_own on public.course_reviews for delete to authenticated using (user_id = auth.uid());

drop policy if exists menu_read on public.menu_items;
create policy menu_read on public.menu_items for select to anon, authenticated using (visible or public.is_mod_up());
drop policy if exists menu_write on public.menu_items;
create policy menu_write on public.menu_items for all to authenticated using (public.is_mod_up()) with check (public.is_mod_up());

drop policy if exists faq_read on public.faqs;
create policy faq_read on public.faqs for select to anon, authenticated using (is_published or public.is_mod_up());
drop policy if exists faq_write on public.faqs;
create policy faq_write on public.faqs for all to authenticated using (public.is_mod_up()) with check (public.is_mod_up());

drop policy if exists feedback_insert on public.feedbacks;
create policy feedback_insert on public.feedbacks for insert to authenticated with check (user_id = auth.uid());
drop policy if exists feedback_read on public.feedbacks;
create policy feedback_read on public.feedbacks for select to authenticated using (user_id = auth.uid() or public.is_mod_up());
drop policy if exists feedback_delete on public.feedbacks;
create policy feedback_delete on public.feedbacks for delete to authenticated using (public.is_mod_up());

drop policy if exists promo_read on public.promo_codes;
create policy promo_read on public.promo_codes for select to authenticated using (public.is_mod_up());
drop policy if exists promo_write on public.promo_codes;
create policy promo_write on public.promo_codes for all to authenticated using (public.is_admin_up()) with check (public.is_admin_up());

drop policy if exists banners_read on public.banners;
create policy banners_read on public.banners for select to anon, authenticated using ((is_active and review_status = 'approved') or public.is_mod_up());
drop policy if exists banners_write on public.banners;
create policy banners_write on public.banners for all to authenticated using (public.is_mod_up()) with check (public.is_mod_up());

drop policy if exists campaigns_all on public.campaigns;
create policy campaigns_all on public.campaigns for all to authenticated using (public.is_mod_up()) with check (public.is_mod_up());

drop policy if exists referrals_read on public.referrals;
create policy referrals_read on public.referrals for select to authenticated using (referrer_id = auth.uid() or public.is_mod_up());

drop policy if exists ai_own_read on public.ai_messages;
create policy ai_own_read on public.ai_messages for select to authenticated using (user_id = auth.uid());
drop policy if exists ai_own_insert on public.ai_messages;
create policy ai_own_insert on public.ai_messages for insert to authenticated with check (user_id = auth.uid());
drop policy if exists ai_own_delete on public.ai_messages;
create policy ai_own_delete on public.ai_messages for delete to authenticated using (user_id = auth.uid());

-- support: new insert rule keeps students from setting staff fields
drop policy if exists support_insert on public.support_requests;
create policy support_insert on public.support_requests for insert to authenticated
  with check (user_id = auth.uid() and status = 'open' and reply is null and assigned_to is null and not escalated and priority = 'normal');

-- ---------------------------------------------------------------------
-- 5. GRANTS
-- ---------------------------------------------------------------------
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on public.promo_codes from anon;
grant select on public.menu_items, public.faqs, public.banners to anon;
grant select on public.orders_ops, public.order_items_ops to authenticated;
revoke all on public.orders_ops, public.order_items_ops from anon;

do $$ declare f text; begin
  foreach f in array array[
    'log_action(text,text,uuid,text)','send_notification(uuid,text,text,text)','activate_trial(uuid,uuid,int)','revoke_trial(uuid)',
    'staff_enroll(uuid,uuid,uuid,int)','staff_unenroll(uuid)','mark_installment(uuid)','review_content(text,uuid,text,text)',
    'set_published(text,uuid,boolean)','warn_user(uuid,text)','set_user_status(uuid,text)','send_campaign(uuid)','set_stock(uuid,int)',
    'set_order_status(uuid,text)','validate_promo(text)','checkout(text,text,text,text,text)','reject_order(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.log_action(text,text,uuid,text) from authenticated;   -- internal only (called by other definer functions)
grant execute on function public.is_active_user() to authenticated;

-- ---------------------------------------------------------------------
-- 6. STORAGE: lesson files (teacher upload), doubt images
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('doubt-images','doubt-images',false) on conflict (id) do nothing;

drop policy if exists ca_private_teacher_insert on storage.objects;
create policy ca_private_teacher_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'private-files' and public.auth_role() = 'teacher' and name like 'lessons/%');

drop policy if exists ca_private_read on storage.objects;
create policy ca_private_read on storage.objects for select to authenticated
  using (bucket_id = 'private-files' and (
    public.is_staff()
    or exists (select 1 from public.books b where b.file_path = storage.objects.name and b.is_published)
    or exists (select 1 from public.lessons l where l.file_path = storage.objects.name and l.is_published and public.has_course_access(l.course_id))
    or exists (select 1 from public.order_items oi
               join public.orders o on o.id = oi.order_id
               join public.products p on p.id = oi.product_id
               where o.user_id = auth.uid() and o.status in ('paid','processing','shipped','delivered') and p.file_path = storage.objects.name)));

drop policy if exists ca_doubt_insert on storage.objects;
create policy ca_doubt_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'doubt-images' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists ca_doubt_read on storage.objects;
create policy ca_doubt_read on storage.objects for select to authenticated
  using (bucket_id = 'doubt-images' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_staff()));

-- ---------------------------------------------------------------------
-- 7. REALTIME (live notification badge)
-- ---------------------------------------------------------------------
do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when others then null; end $$;

-- ---------------------------------------------------------------------
-- 8. DEFAULT SETTINGS
-- ---------------------------------------------------------------------
insert into public.site_settings(key, value) values
  ('branding', jsonb_build_object('site_name','Classical Academy','primary','#5633A5','dark','#291858')),
  ('trial', jsonb_build_object('default_days', 7))
on conflict (key) do nothing;
