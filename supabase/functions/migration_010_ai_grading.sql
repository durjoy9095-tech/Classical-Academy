-- =====================================================================
-- Classical Academy — migration 010: AI grading of written (সৃজনশীল / সংক্ষিপ্ত) answers
-- Run in Supabase SQL Editor AFTER schema.sql and migrations 002-009. Safe to run again.
--
--  * Teacher may write a model answer / marking guide per written question (students can NEVER read it).
--  * When a student submits, the attempt becomes ai_status='pending'. The Edge Function `grade-exam`
--    marks it, writes the marks and the attempt becomes 'graded' (the student is notified by the existing trigger).
--  * Unreadable handwriting / AI errors never give a silent zero: the attempt waits for the teacher.
--  * Per-question AI marks and comments live in a separate table; the student sees them only after
--    the exam's end time (so answers cannot leak to classmates who are still sitting the exam).
-- =====================================================================
alter table public.questions add column if not exists model_answer text;
alter table public.question_bank add column if not exists model_answer text;
alter table public.exams add column if not exists ai_grading boolean not null default true;

alter table public.exam_attempts add column if not exists ai_status text;
alter table public.exam_attempts drop constraint if exists exam_attempts_ai_status_check;
alter table public.exam_attempts add constraint exam_attempts_ai_status_check
  check (ai_status is null or ai_status in ('pending','grading','done','failed','review'));
alter table public.exam_attempts add column if not exists ai_started_at timestamptz;
alter table public.exam_attempts add column if not exists ai_graded_at timestamptz;
alter table public.exam_attempts add column if not exists graded_by text;
alter table public.exam_attempts drop constraint if exists exam_attempts_graded_by_check;
alter table public.exam_attempts add constraint exam_attempts_graded_by_check check (graded_by is null or graded_by in ('ai','teacher'));

-- per-question AI result (staff only; students get it through exam_review() after the exam ends)
create table if not exists public.attempt_ai (
  attempt_id uuid primary key references public.exam_attempts(id) on delete cascade,
  results jsonb not null default '[]'::jsonb,     -- [{id, score, max, readable, feedback}]
  model text,
  created_at timestamptz not null default now()
);
alter table public.attempt_ai enable row level security;
revoke all on public.attempt_ai from anon, authenticated;
grant select on public.attempt_ai to authenticated;
drop policy if exists attempt_ai_staff on public.attempt_ai;
create policy attempt_ai_staff on public.attempt_ai for select to authenticated
  using (exists (select 1 from public.exam_attempts a where a.id = attempt_id and public.manages_exam(a.exam_id)));

-- submit: written answers wait for the AI (unless the teacher switched AI grading off for that exam)
create or replace function public.submit_exam(p_attempt uuid, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.exam_attempts; e public.exams; sc numeric; has_written boolean;
begin
  select * into a from public.exam_attempts where id = p_attempt and user_id = auth.uid() for update;
  if not found then raise exception 'exam not available'; end if;
  if a.status <> 'in_progress' then raise exception 'already submitted'; end if;
  select * into e from public.exams where id = a.exam_id;
  if now() > a.started_at + make_interval(mins => e.duration_minutes) + interval '45 seconds' then
    p_answers := '{}'::jsonb;                         -- too late: answers discarded
  end if;
  select coalesce(sum(q.marks),0) into sc from public.questions q
    where q.exam_id = a.exam_id and q.kind = 'mcq'
      and jsonb_typeof(p_answers -> q.id::text) = 'number'
      and (p_answers ->> q.id::text)::int = q.correct_index;
  select exists(select 1 from public.questions where exam_id = a.exam_id and kind = 'written') into has_written;
  update public.exam_attempts set answers = p_answers, submitted_at = now(), mcq_score = sc,
      written_score = case when has_written then null else 0 end,
      status = case when has_written then 'submitted' else 'graded' end,
      ai_status = case when has_written and e.ai_grading then 'pending' else null end
    where id = p_attempt returning * into a;
  return to_jsonb(a);
end $$;

-- review: also returns the AI marks/comment for written questions, but only after the exam window is over
create or replace function public.exam_review(p_attempt uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a public.exam_attempts; e public.exams; ai jsonb := '[]'::jsonb; show_ai boolean;
begin
  select * into a from public.exam_attempts where id = p_attempt and user_id = auth.uid();
  if not found or a.status = 'in_progress' then raise exception 'exam not available'; end if;
  select * into e from public.exams where id = a.exam_id;
  show_ai := a.status = 'graded' and a.graded_by = 'ai' and (e.end_at is null or now() > e.end_at);
  if show_ai then select coalesce(r.results, '[]'::jsonb) into ai from public.attempt_ai r where r.attempt_id = p_attempt; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'body', q.body,
            'options', q.options, 'marks', q.marks, 'correct_index', q.correct_index,
            'ai', (select x from jsonb_array_elements(ai) x where x ->> 'id' = q.id::text limit 1))
            order by q.position), '[]'::jsonb) from public.questions q where q.exam_id = a.exam_id);
end $$;

-- ---------------------------------------------------------------- used only by the Edge Function (service role)
-- claim an attempt for grading (atomic, so two clicks never grade twice)
create or replace function public.ai_grade_claim(p_attempt uuid, p_force boolean default false) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.exam_attempts set ai_status = 'grading', ai_started_at = now()
   where id = p_attempt
     and (
       (status = 'submitted' and (ai_status in ('pending','failed','review')
            or (ai_status = 'grading' and ai_started_at < now() - interval '3 minutes')))
       or (p_force and status in ('submitted','graded')
            and (ai_status is distinct from 'grading' or ai_started_at < now() - interval '3 minutes'))
     );
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- save the result. p_review = true -> the teacher must look at it (no marks are published)
create or replace function public.ai_grade_finish(p_attempt uuid, p_results jsonb, p_total numeric, p_model text, p_review boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.attempt_ai(attempt_id, results, model) values (p_attempt, coalesce(p_results, '[]'::jsonb), p_model)
    on conflict (attempt_id) do update set results = excluded.results, model = excluded.model, created_at = now();
  if p_review then
    update public.exam_attempts set ai_status = 'review', ai_graded_at = now() where id = p_attempt;
  else
    update public.exam_attempts set written_score = p_total, status = 'graded', ai_status = 'done', graded_by = 'ai', ai_graded_at = now()
     where id = p_attempt;
  end if;
end $$;

create or replace function public.ai_grade_fail(p_attempt uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.exam_attempts set ai_status = 'failed' where id = p_attempt and ai_status = 'grading';
end $$;

revoke execute on function public.ai_grade_claim(uuid, boolean), public.ai_grade_finish(uuid, jsonb, numeric, text, boolean), public.ai_grade_fail(uuid)
  from public, anon, authenticated;
grant execute on function public.ai_grade_claim(uuid, boolean), public.ai_grade_finish(uuid, jsonb, numeric, text, boolean), public.ai_grade_fail(uuid) to service_role;
