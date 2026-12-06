-- =====================================================================
-- Classical Academy — migration 004: editable role permissions (Super Admin only)
-- Run in Supabase SQL Editor AFTER schema.sql, migration_002 and 003. Safe to run again.
--
-- How it works
--   * role_permissions holds one on/off row per (permission, role) for admin / moderator / teacher.
--   * Everybody who is signed in can READ it (the app needs it to build menus).
--   * Only a SUPER ADMIN can change it, and only through the two functions below (checked in the database,
--     not in the browser). Every change is written to the audit log.
--   * A switch can only turn OFF something a role has by default. It can never give a role more power than the
--     database rules (RLS) already allow, and the Super Admin can never lock themselves out.
-- =====================================================================
create table if not exists public.role_permissions (
  perm text not null,
  role text not null check (role in ('admin','moderator','teacher')),
  allowed boolean not null default true,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (perm, role)
);

alter table public.role_permissions enable row level security;
drop policy if exists roleperm_read on public.role_permissions;
create policy roleperm_read on public.role_permissions for select to authenticated using (true);
revoke all on public.role_permissions from anon, authenticated;
grant select on public.role_permissions to authenticated;
grant all on public.role_permissions to service_role;

-- the permissions that can be switched (same list as js/perms.js)
create or replace function public._perm_defaults() returns table(perm text, role text) language sql immutable as $$
  select * from (values
    ('users_view','admin'),('users_view','moderator'),('users_view','teacher'),
    ('own_content','admin'),('own_content','teacher'),
    ('all_content','admin'),
    ('review','admin'),('review','moderator'),
    ('enroll','admin'),('enroll','moderator'),
    ('payments','admin'),
    ('stock','admin'),('stock','moderator'),
    ('promo','admin'),
    ('campaign','admin'),('campaign','moderator'),
    ('inbox','admin'),('inbox','moderator'),
    ('support','admin'),('support','moderator'),
    ('audit','admin')
  ) as t(perm, role)
$$;

insert into public.role_permissions(perm, role, allowed)
  select perm, role, true from public._perm_defaults() on conflict do nothing;

-- Super Admin: switch one permission on/off
create or replace function public.set_role_permission(p_perm text, p_role text, p_allowed boolean) returns void
language plpgsql security definer set search_path = public as $$
declare old boolean;
begin
  if not public.is_super() then raise exception 'শুধু সুপার অ্যাডমিন এটি পরিবর্তন করতে পারেন।' using errcode = '42501'; end if;
  if not exists (select 1 from public._perm_defaults() d where d.perm = p_perm and d.role = p_role) then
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

-- Super Admin: back to the defaults (everything on)
create or replace function public.reset_role_permissions() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super() then raise exception 'শুধু সুপার অ্যাডমিন এটি পরিবর্তন করতে পারেন।' using errcode = '42501'; end if;
  update public.role_permissions set allowed = true, updated_by = auth.uid(), updated_at = now() where allowed = false;
  insert into public.audit_log(actor_id, action, table_name, record_id, new_data)
    values (auth.uid(), 'permission_reset', 'role_permissions', 'all', '{"allowed":true}'::jsonb);
end $$;

revoke execute on function public.set_role_permission(text, text, boolean), public.reset_role_permissions() from public, anon;
grant execute on function public.set_role_permission(text, text, boolean), public.reset_role_permissions() to authenticated;
