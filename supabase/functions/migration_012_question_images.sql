-- =====================================================================
-- Classical Academy — migration 012: question image (উদ্দীপকের ছবি) for MCQ + written questions
-- Run in Supabase SQL Editor AFTER migrations 002-011. Safe to run again.
--  * questions.image_url / question_bank.image_url : public image URL (bucket public-media)
--  * questions_public (what a student sees while sitting) now also returns image_url
--  * exam_review (result page) now also returns image_url
-- =====================================================================
alter table public.questions add column if not exists image_url text;
alter table public.question_bank add column if not exists image_url text;

-- new column goes LAST (CREATE OR REPLACE VIEW can only append columns)
create or replace view public.questions_public as
  select q.id, q.exam_id, q.kind, q.body, q.options, q.marks, q.position, q.image_url
  from public.questions q
  where exists (select 1 from public.exam_attempts a
                where a.exam_id = q.exam_id and a.user_id = auth.uid() and a.status = 'in_progress');
grant select on public.questions_public to authenticated;
revoke all on public.questions_public from anon;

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
            'options', q.options, 'marks', q.marks, 'correct_index', q.correct_index, 'image_url', q.image_url,
            'ai', (select x from jsonb_array_elements(ai) x where x ->> 'id' = q.id::text limit 1))
            order by q.position), '[]'::jsonb) from public.questions q where q.exam_id = a.exam_id);
end $$;
revoke execute on function public.exam_review(uuid) from public, anon;
grant execute on function public.exam_review(uuid) to authenticated;
