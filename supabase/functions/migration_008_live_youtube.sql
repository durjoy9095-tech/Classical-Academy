-- =====================================================================
-- Classical Academy — migration 008: LIVE CLASS v2  (YouTube Live video + live chat + automatic start)
-- Run in Supabase SQL Editor AFTER migration_007. Safe to run again.
--
--  * At the scheduled time the class turns LIVE by itself and the class teacher gets a notification with a link.
--  * The teacher pastes the YouTube live link; students are notified and the video starts for them.
--  * Live chat for enrolled students + teacher (saved, real-time, teacher/admin can delete messages).
--  * You can assign a different teacher to one class (otherwise the course teacher is used).
--  * When the class ends, the YouTube link automatically becomes the recording.
-- =====================================================================
alter table public.lessons add column if not exists live_teacher uuid references public.teachers(id) on delete set null;
alter table public.lessons add column if not exists live_teacher_notified_at timestamptz;
alter table public.lessons add column if not exists stream_notified_at timestamptz;

-- the Jitsi parts of migration 007 are no longer used
drop function if exists public.live_join(uuid);
drop table if exists public.live_rooms;

-- host = admin / super admin, or the teacher assigned to this class (default: the course teacher)
create or replace function public._live_host(p_lesson uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin_up() or exists (
    select 1 from public.lessons l
      join public.courses c on c.id = l.course_id
      join public.teachers t on t.id = coalesce(l.live_teacher, c.teacher_id)
    where l.id = p_lesson and t.profile_id = auth.uid())
$$;

-- Time-based changes: start due classes (and tell the teacher), end very old live classes. Safe to call any time.
create or replace function public.live_sync() returns int
language plpgsql security definer set search_path = public as $$
declare l public.lessons; c public.courses; n int := 0; tp uuid;
begin
  update public.lessons set live_state = 'ended', live_ended_at = now(), recording_url = coalesce(recording_url, video_url)
    where kind = 'live' and live_state = 'live' and coalesce(live_started_at, live_at) < now() - interval '6 hours';
  for l in select * from public.lessons
           where kind = 'live' and is_published and live_state = 'scheduled'
             and live_at is not null and live_at <= now() and live_at > now() - interval '6 hours' loop
    update public.lessons set live_state = 'live', live_started_at = now() where id = l.id;
    n := n + 1;
    if l.live_teacher_notified_at is null then
      select * into c from public.courses where id = l.course_id;
      select t.profile_id into tp from public.teachers t where t.id = coalesce(l.live_teacher, c.teacher_id);
      if tp is not null then
        insert into public.notifications(user_id, title, body, kind, link)
          values (tp, '● আপনার ক্লাসের সময় হয়েছে', c.title || ' — ' || l.title || '। এখনই ক্লাসরুমে গিয়ে ইউটিউব লাইভের লিংক দিন।', 'live', '/live/' || l.id);
      end if;
      update public.lessons set live_teacher_notified_at = now() where id = l.id;
    end if;
  end loop;
  return n;
end $$;

-- Host: manual start / end / back to scheduled
create or replace function public.live_set_state(p_lesson uuid, p_state text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.lessons where id = p_lesson and kind = 'live') then raise exception 'লাইভ ক্লাস পাওয়া যায়নি।' using errcode = 'P0002'; end if;
  if not public._live_host(p_lesson) then raise exception 'আপনি এই ক্লাস চালাতে পারবেন না।' using errcode = '42501'; end if;
  if p_state not in ('scheduled','live','ended') then raise exception 'ভুল অবস্থা।' using errcode = '22023'; end if;
  update public.lessons set live_state = p_state,
      live_started_at = case when p_state = 'live' and live_state <> 'live' then now() else live_started_at end,
      live_ended_at = case when p_state = 'ended' then now() when p_state = 'live' then null else live_ended_at end,
      recording_url = case when p_state = 'ended' then coalesce(recording_url, video_url) else recording_url end
    where id = p_lesson;
end $$;

-- Host: paste (or clear) the YouTube live link. Students are told the first time the video starts.
create or replace function public.live_set_stream(p_lesson uuid, p_url text) returns void
language plpgsql security definer set search_path = public as $$
declare l public.lessons; c public.courses; u text := nullif(btrim(coalesce(p_url, '')), '');
begin
  select * into l from public.lessons where id = p_lesson and kind = 'live';
  if not found then raise exception 'লাইভ ক্লাস পাওয়া যায়নি।' using errcode = 'P0002'; end if;
  if not public._live_host(p_lesson) then raise exception 'আপনি এই ক্লাস চালাতে পারবেন না।' using errcode = '42501'; end if;
  if u is not null and u !~* '^https://(www\.|m\.)?(youtube\.com|youtu\.be)/' then raise exception 'শুধু ইউটিউব লিংক (https://youtube.com/… বা https://youtu.be/…) দিন।' using errcode = '22023'; end if;
  update public.lessons set video_url = u,
      live_state = case when u is not null then 'live' else live_state end,
      live_started_at = case when u is not null then coalesce(live_started_at, now()) else live_started_at end,
      live_ended_at = case when u is not null then null else live_ended_at end
    where id = p_lesson;
  if u is not null and l.stream_notified_at is null then
    select * into c from public.courses where id = l.course_id;
    insert into public.notifications(user_id, title, body, kind, link)
      select e.user_id, '● লাইভ ক্লাস শুরু হয়েছে', c.title || ' — ' || l.title || '। এখনই যোগ দিন।', 'live', '/live/' || l.id
      from public.enrollments e where e.course_id = l.course_id;
    update public.lessons set stream_notified_at = now() where id = p_lesson;
  end if;
end $$;

-- Host: recording link (empty = remove)
create or replace function public.live_set_recording(p_lesson uuid, p_url text) returns void
language plpgsql security definer set search_path = public as $$
declare u text := nullif(btrim(coalesce(p_url, '')), '');
begin
  if not public._live_host(p_lesson) then raise exception 'অনুমতি নেই।' using errcode = '42501'; end if;
  if u is not null and u !~* '^https://' then raise exception 'সঠিক লিংক (https://…) দিন।' using errcode = '22023'; end if;
  update public.lessons set recording_url = u where id = p_lesson and kind = 'live';
end $$;

-- Enter the class page: checks enrolment, records attendance once the video is running.
create or replace function public.live_enter(p_lesson uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l public.lessons; host boolean; nm text;
begin
  if auth.uid() is null then raise exception 'লগইন করুন।' using errcode = '28000'; end if;
  perform public.live_sync();
  select * into l from public.lessons where id = p_lesson and kind = 'live';
  if not found then raise exception 'লাইভ ক্লাস পাওয়া যায়নি।' using errcode = 'P0002'; end if;
  host := public._live_host(p_lesson);
  if not host and (not l.is_published or not exists (select 1 from public.enrollments e join public.courses c on c.id = e.course_id
       where e.course_id = l.course_id and e.user_id = auth.uid() and c.is_published)) then
    raise exception 'এই ক্লাসে যোগ দিতে কোর্সে ভর্তি হতে হবে।' using errcode = '42501';
  end if;
  select full_name into nm from public.profiles where id = auth.uid();
  if not host and l.live_state = 'live' and l.video_url is not null then
    insert into public.live_attendance(lesson_id, user_id) values (p_lesson, auth.uid())
      on conflict (lesson_id, user_id) do update set last_seen = now();
  end if;
  return jsonb_build_object('host', host, 'name', coalesce(nm, 'শিক্ষার্থী'), 'state', l.live_state);
end $$;

-- ---------------------------------------------------------------- live chat
create table if not exists public.live_chat (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  author text not null,
  is_staff boolean not null default false,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists idx_live_chat on public.live_chat(lesson_id, created_at);
alter table public.live_chat enable row level security;
revoke all on public.live_chat from anon, authenticated;
grant select on public.live_chat to authenticated;
drop policy if exists livechat_read on public.live_chat;
create policy livechat_read on public.live_chat for select to authenticated
  using (public._live_host(lesson_id) or exists (select 1 from public.lessons l where l.id = lesson_id and public.has_course_access(l.course_id)));

create or replace function public.live_chat_send(p_lesson uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare l public.lessons; host boolean; b text := btrim(coalesce(p_body, '')); nm text;
begin
  if auth.uid() is null then raise exception 'লগইন করুন।' using errcode = '28000'; end if;
  select * into l from public.lessons where id = p_lesson and kind = 'live';
  if not found then raise exception 'লাইভ ক্লাস পাওয়া যায়নি।' using errcode = 'P0002'; end if;
  host := public._live_host(p_lesson);
  if not host and (not l.is_published or not exists (select 1 from public.enrollments e where e.course_id = l.course_id and e.user_id = auth.uid())) then
    raise exception 'চ্যাট করতে কোর্সে ভর্তি হতে হবে।' using errcode = '42501';
  end if;
  if not host and l.live_state <> 'live' then raise exception 'ক্লাস চলার সময় চ্যাট করা যাবে।' using errcode = 'P0001'; end if;
  if b = '' then return; end if;
  if char_length(b) > 500 then raise exception 'মেসেজ ৫০০ অক্ষরের বেশি হবে না।' using errcode = '22023'; end if;
  if exists (select 1 from public.live_chat where lesson_id = p_lesson and user_id = auth.uid() and created_at > now() - interval '2 seconds') then
    raise exception 'একটু ধীরে লিখুন।' using errcode = 'P0001';
  end if;
  select full_name into nm from public.profiles where id = auth.uid();
  insert into public.live_chat(lesson_id, user_id, author, is_staff, body) values (p_lesson, auth.uid(), coalesce(nm, 'শিক্ষার্থী'), host, b);
end $$;

create or replace function public.live_chat_delete(p_msg uuid) returns void
language plpgsql security definer set search_path = public as $$
declare lid uuid;
begin
  select lesson_id into lid from public.live_chat where id = p_msg;
  if lid is null then return; end if;
  if not public._live_host(lid) then raise exception 'অনুমতি নেই।' using errcode = '42501'; end if;
  delete from public.live_chat where id = p_msg;
end $$;

do $$ begin
  alter publication supabase_realtime add table public.live_chat;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- re-arm the teacher message when the class time is moved
create or replace function public._live_time_changed() returns trigger language plpgsql as $$
begin
  if new.live_at is distinct from old.live_at then
    new.reminder_sent_at := null;
    if new.live_state = 'scheduled' then new.live_teacher_notified_at := null; end if;
  end if;
  return new;
end $$;

-- the chat read-policy calls this helper, so signed-in users must be able to execute it (it only answers 'am I the host?')
grant execute on function public._live_host(uuid) to authenticated;
revoke execute on function public.live_sync(), public.live_set_stream(uuid, text), public.live_set_recording(uuid, text), public.live_enter(uuid),
  public.live_chat_send(uuid, text), public.live_chat_delete(uuid) from public, anon;
grant execute on function public.live_sync(), public.live_set_stream(uuid, text), public.live_set_recording(uuid, text), public.live_enter(uuid),
  public.live_chat_send(uuid, text), public.live_chat_delete(uuid) to authenticated;
revoke execute on function public.live_set_state(uuid, text) from public, anon;
grant execute on function public.live_set_state(uuid, text) to authenticated;

-- every minute: start due classes + message the teacher (needs pg_cron: Dashboard → Database → Extensions → pg_cron)
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'ca-live-sync';
    perform cron.schedule('ca-live-sync', '* * * * *', 'select public.live_sync()');
  end if;
exception when others then raise notice 'pg_cron scheduling skipped: %', sqlerrm;
end $$;
