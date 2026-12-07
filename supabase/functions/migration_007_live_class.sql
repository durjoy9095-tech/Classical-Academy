-- =====================================================================
-- Classical Academy — migration 007: LIVE CLASS inside the site (free Jitsi video call)
-- Run in Supabase SQL Editor AFTER schema.sql and migrations 002-006. Safe to run again.
--
--  * The secret room name is kept in a private table; students get it ONLY through live_join(),
--    which checks enrolment and that the teacher has started the class.
--  * Teacher / admin start & end the class (live_set_state). Students are notified when it starts.
--  * Attendance (হাজিরা) is recorded while the student keeps the class page open (live_ping).
--  * Reminders: live_send_reminders() notifies enrolled students ~30 min before class.
--    It is scheduled with pg_cron when that extension is enabled (see bottom).
-- =====================================================================

alter table public.lessons add column if not exists live_state text not null default 'scheduled';
alter table public.lessons drop constraint if exists lessons_live_state_check;
alter table public.lessons add constraint lessons_live_state_check check (live_state in ('scheduled','live','ended'));
alter table public.lessons add column if not exists recording_url text;
alter table public.lessons add column if not exists live_started_at timestamptz;
alter table public.lessons add column if not exists live_ended_at timestamptz;
alter table public.lessons add column if not exists reminder_sent_at timestamptz;

-- private room names (nobody can read this table directly)
create table if not exists public.live_rooms (
  lesson_id uuid primary key references public.lessons(id) on delete cascade,
  room text not null default ('ca-' || replace(gen_random_uuid()::text, '-', '')),
  created_at timestamptz not null default now()
);
alter table public.live_rooms enable row level security;
revoke all on public.live_rooms from anon, authenticated;

create table if not exists public.live_attendance (
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  first_joined timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  seconds int not null default 0,
  primary key (lesson_id, user_id)
);
alter table public.live_attendance enable row level security;
revoke all on public.live_attendance from anon, authenticated;
grant select on public.live_attendance to authenticated;
drop policy if exists liveatt_read on public.live_attendance;
create policy liveatt_read on public.live_attendance for select to authenticated
  using (user_id = auth.uid() or public.is_admin_up()
         or exists (select 1 from public.lessons l where l.id = lesson_id and public.teaches_course(l.course_id)));

-- who may run a class (host) = admin / super admin, or the teacher of that course
create or replace function public._live_host(p_lesson uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin_up() or exists (select 1 from public.lessons l where l.id = p_lesson and public.teaches_course(l.course_id))
$$;

-- Teacher/admin: start or end the class
create or replace function public.live_set_state(p_lesson uuid, p_state text) returns void
language plpgsql security definer set search_path = public as $$
declare l public.lessons; c public.courses;
begin
  select * into l from public.lessons where id = p_lesson and kind = 'live';
  if not found then raise exception 'লাইভ ক্লাস পাওয়া যায়নি।' using errcode = 'P0002'; end if;
  if not public._live_host(p_lesson) then raise exception 'আপনি এই ক্লাস চালাতে পারবেন না।' using errcode = '42501'; end if;
  if p_state not in ('scheduled','live','ended') then raise exception 'ভুল অবস্থা।' using errcode = '22023'; end if;
  insert into public.live_rooms(lesson_id) values (p_lesson) on conflict do nothing;
  update public.lessons set live_state = p_state,
      live_started_at = case when p_state = 'live' and live_state <> 'live' then now() else live_started_at end,
      live_ended_at = case when p_state = 'ended' then now() else live_ended_at end
    where id = p_lesson;
  if p_state = 'live' and l.live_state <> 'live' then
    select * into c from public.courses where id = l.course_id;
    insert into public.notifications(user_id, title, body, kind, link)
      select e.user_id, '● লাইভ ক্লাস শুরু হয়েছে', c.title || ' — ' || l.title || '। এখনই যোগ দিন।', 'live', '/course/' || l.course_id
      from public.enrollments e where e.course_id = l.course_id;
  end if;
end $$;

-- Join: returns the private room. Students only while the class is live.
create or replace function public.live_join(p_lesson uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l public.lessons; host boolean; r text; nm text;
begin
  if auth.uid() is null then raise exception 'লগইন করুন।' using errcode = '28000'; end if;
  select * into l from public.lessons where id = p_lesson and kind = 'live';
  if not found then raise exception 'লাইভ ক্লাস পাওয়া যায়নি।' using errcode = 'P0002'; end if;
  host := public._live_host(p_lesson);
  if not host then
    if not l.is_published or not exists (select 1 from public.enrollments e join public.courses c on c.id = e.course_id
         where e.course_id = l.course_id and e.user_id = auth.uid() and c.is_published) then
      raise exception 'এই ক্লাসে যোগ দিতে কোর্সে ভর্তি হতে হবে।' using errcode = '42501';
    end if;
    if l.live_state <> 'live' then raise exception 'ক্লাস এখনো শুরু হয়নি।' using errcode = 'P0001'; end if;
  end if;
  insert into public.live_rooms(lesson_id) values (p_lesson) on conflict do nothing;
  select room into r from public.live_rooms where lesson_id = p_lesson;
  select full_name into nm from public.profiles where id = auth.uid();
  if not host then
    insert into public.live_attendance(lesson_id, user_id) values (p_lesson, auth.uid())
      on conflict (lesson_id, user_id) do update set last_seen = now();
  end if;
  return jsonb_build_object('room', r, 'name', coalesce(nm, 'শিক্ষার্থী'), 'host', host, 'state', l.live_state);
end $$;

-- Heartbeat every ~30s while the student is in class
create or replace function public.live_ping(p_lesson uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare st text;
begin
  select live_state into st from public.lessons where id = p_lesson and kind = 'live';
  if st is distinct from 'live' then return false; end if;
  update public.live_attendance set seconds = seconds + least(extract(epoch from (now() - last_seen))::int, 90), last_seen = now()
    where lesson_id = p_lesson and user_id = auth.uid();
  return true;
end $$;

-- Teacher/admin: attendance sheet = every enrolled student, present or absent
create or replace function public.live_attendance_list(p_lesson uuid)
returns table(user_id uuid, full_name text, mobile text, present boolean, first_joined timestamptz, minutes int)
language plpgsql security definer set search_path = public as $$
begin
  if not public._live_host(p_lesson) then raise exception 'অনুমতি নেই।' using errcode = '42501'; end if;
  return query
    select p.id, p.full_name, p.mobile, (a.user_id is not null), a.first_joined, coalesce(a.seconds / 60, 0)
    from public.lessons l
    join public.enrollments e on e.course_id = l.course_id
    join public.profiles p on p.id = e.user_id
    left join public.live_attendance a on a.lesson_id = l.id and a.user_id = p.id
    where l.id = p_lesson
    order by (a.user_id is null), p.full_name;
end $$;

-- Teacher/admin: send the reminder right now
create or replace function public.live_remind_now(p_lesson uuid) returns int
language plpgsql security definer set search_path = public as $$
declare l public.lessons; c public.courses; n int;
begin
  select * into l from public.lessons where id = p_lesson and kind = 'live';
  if not found then raise exception 'লাইভ ক্লাস পাওয়া যায়নি।' using errcode = 'P0002'; end if;
  if not public._live_host(p_lesson) then raise exception 'অনুমতি নেই।' using errcode = '42501'; end if;
  select * into c from public.courses where id = l.course_id;
  insert into public.notifications(user_id, title, body, kind, link)
    select e.user_id, '⏰ লাইভ ক্লাসের রিমাইন্ডার', c.title || ' — ' || l.title ||
           coalesce(' (' || to_char(l.live_at at time zone 'Asia/Dhaka', 'DD Mon, HH12:MI AM') || ')', ''), 'live', '/course/' || l.course_id
    from public.enrollments e where e.course_id = l.course_id;
  get diagnostics n = row_count;
  update public.lessons set reminder_sent_at = now() where id = p_lesson;
  return n;
end $$;

-- Automatic reminder (called by pg_cron, never by the browser)
create or replace function public.live_send_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare l public.lessons; c public.courses; total int := 0; n int;
begin
  for l in select * from public.lessons
           where kind = 'live' and is_published and live_state = 'scheduled' and reminder_sent_at is null
             and live_at is not null and live_at > now() and live_at <= now() + interval '30 minutes' loop
    select * into c from public.courses where id = l.course_id;
    insert into public.notifications(user_id, title, body, kind, link)
      select e.user_id, '⏰ ৩০ মিনিটের মধ্যে লাইভ ক্লাস', c.title || ' — ' || l.title ||
             ' (' || to_char(l.live_at at time zone 'Asia/Dhaka', 'HH12:MI AM') || ')', 'live', '/course/' || l.course_id
      from public.enrollments e where e.course_id = l.course_id;
    get diagnostics n = row_count; total := total + n;
    update public.lessons set reminder_sent_at = now() where id = l.id;
  end loop;
  return total;
end $$;

revoke execute on function public._live_host(uuid), public.live_set_state(uuid, text), public.live_join(uuid), public.live_ping(uuid),
  public.live_attendance_list(uuid), public.live_remind_now(uuid), public.live_send_reminders() from public, anon;
grant execute on function public.live_set_state(uuid, text), public.live_join(uuid), public.live_ping(uuid),
  public.live_attendance_list(uuid), public.live_remind_now(uuid) to authenticated;

-- If the teacher moves the class time, allow a fresh reminder
create or replace function public._live_time_changed() returns trigger language plpgsql as $$
begin
  if new.live_at is distinct from old.live_at then new.reminder_sent_at := null; end if;
  return new;
end $$;
drop trigger if exists trg_live_time on public.lessons;
create trigger trg_live_time before update of live_at on public.lessons for each row execute function public._live_time_changed();

-- Automatic reminders every 5 minutes (needs the pg_cron extension: Dashboard → Database → Extensions → pg_cron → enable).
-- If pg_cron is not on, nothing breaks: teachers can still press the "রিমাইন্ডার পাঠান" button.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'ca-live-reminders';
    perform cron.schedule('ca-live-reminders', '*/5 * * * *', 'select public.live_send_reminders()');
  end if;
exception when others then raise notice 'pg_cron scheduling skipped: %', sqlerrm;
end $$;
