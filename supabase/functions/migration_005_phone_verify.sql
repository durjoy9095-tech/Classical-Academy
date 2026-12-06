-- =====================================================================
-- Classical Academy — migration 005: mobile-number verification (free, via Telegram)
-- Run in Supabase SQL Editor after schema.sql, migration_002/003/004. Safe to run again.
--
-- How it works
--   * The student proves they own the number by signing in with Telegram (Telegram has already verified
--     the number by SMS). The `phone-verify` Edge Function checks Telegram's signed proof and, only if the
--     number matches the one on the profile, sets profiles.mobile_verified = true. No SMS cost.
--   * profiles.mobile_verified can never be set from the browser (guard trigger from migration_002), and
--     it is reset automatically when the mobile number is edited.
--   * While `site_settings.phone_verify.required` is true, a STUDENT cannot create an order or enrol
--     (checked in the database) until the number is verified.
-- =====================================================================
insert into public.site_settings(key, value)
  values ('phone_verify', '{"required": true, "tg_client_id": ""}'::jsonb)
  on conflict (key) do nothing;

-- Telegram proofs that were already used (a proof works only once)
create table if not exists public.tg_proofs (
  token_hash text primary key,
  used_at timestamptz not null default now()
);
alter table public.tg_proofs enable row level security;
revoke all on public.tg_proofs from anon, authenticated;
grant all on public.tg_proofs to service_role;

-- a mobile number can be verified on only ONE account
create unique index if not exists uq_profiles_verified_mobile on public.profiles(mobile) where mobile_verified;

create or replace function public.phone_verify_required() returns boolean
language sql stable security definer set search_path = public as $$
  -- only active once a Telegram client id has been entered (otherwise nobody could ever verify)
  select coalesce((select (value->>'required')::boolean and coalesce(value->>'tg_client_id','') <> ''
                   from public.site_settings where key = 'phone_verify'), false);
$$;

-- students must have a verified number before ordering / enrolling themselves
create or replace function public.require_verified_mobile() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null or uid is distinct from new.user_id then return new; end if;   -- staff / system actions
  if not public.phone_verify_required() then return new; end if;
  if exists (select 1 from public.profiles where id = uid and role = 'student' and not mobile_verified) then
    raise exception 'MOBILE_NOT_VERIFIED: আগে মোবাইল নম্বর যাচাই করুন।' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists trg_orders_verified_mobile on public.orders;
create trigger trg_orders_verified_mobile before insert on public.orders
  for each row execute function public.require_verified_mobile();
drop trigger if exists trg_enrollments_verified_mobile on public.enrollments;
create trigger trg_enrollments_verified_mobile before insert on public.enrollments
  for each row execute function public.require_verified_mobile();
