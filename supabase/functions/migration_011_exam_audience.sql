-- =====================================================================
-- Classical Academy — migration 011: exams are shown only to students of the chosen course
-- Run in Supabase SQL Editor AFTER schema.sql and migrations 002-010. Safe to run again.
--
--  * exams.course_id  = the course whose students may see / take the exam
--      (enrolled students and students on an active free trial of that course).
--  * exams.for_all    = true -> every student of the class (the old behaviour). Chosen on purpose by the teacher/admin.
--  * EXISTING exams keep working: they are switched to "for all" once, when this migration is first run.
--  * New exams are course-only unless "for all" is ticked. An exam with neither is visible to nobody (safe default).
--  * Enforced in the database (list + start_exam), not only in the screen.
-- =====================================================================
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'exams' and column_name = 'for_all') then
    alter table public.exams add column for_all boolean not null default false;
    update public.exams set for_all = true;            -- one-time: old exams stay visible exactly as before
  end if;
end $$;
alter table public.exams add column if not exists course_id uuid references public.courses(id) on delete set null;
create index if not exists exams_course_idx on public.exams(course_id);

-- may the current user see this exam? (staff, the right students, or someone who already sat it)
create or replace function public.exam_visible(p_exam uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_staff() or exists (
    select 1 from public.exams e where e.id = p_exam and e.is_published
      and (e.for_all or (e.course_id is not null and public.has_course_access(e.course_id))))
  or exists (select 1 from public.exam_attempts a where a.exam_id = p_exam and a.user_id = auth.uid())
$$;
revoke execute on function public.exam_visible(uuid) from public, anon;
grant execute on function public.exam_visible(uuid) to authenticated;

drop policy if exists exams_read on public.exams;
create policy exams_read on public.exams for select to authenticated using (public.exam_visible(id));

-- starting a NEW attempt also requires access
create or replace function public.start_exam(p_exam uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.exams; a public.exam_attempts;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into e from public.exams where id = p_exam and is_published;
  if not found then raise exception 'exam not available'; end if;
  select * into a from public.exam_attempts where exam_id = p_exam and user_id = auth.uid();
  if not found then
    if not (e.for_all or (e.course_id is not null and public.has_course_access(e.course_id))) then
      raise exception 'এই পরীক্ষা শুধু নির্ধারিত কোর্সের শিক্ষার্থীদের জন্য।' using errcode = '42501';
    end if;
    if e.start_at is not null and now() < e.start_at then raise exception 'exam not started'; end if;
    if e.end_at is not null and now() > e.end_at then raise exception 'exam ended'; end if;
    insert into public.exam_attempts(exam_id, user_id) values (p_exam, auth.uid()) returning * into a;
  end if;
  return jsonb_build_object('attempt', to_jsonb(a), 'duration_minutes', e.duration_minutes, 'server_now', now());
end $$;
revoke execute on function public.start_exam(uuid) from public, anon;
grant execute on function public.start_exam(uuid) to authenticated;
