-- 教課紀錄 v2：App 自己有學生資料與上課時段，行事曆只當參考；每月 5 號鎖定上個月
--
-- - pa_student_slots：每位學生固定的上課時段（每週／隔週）。約課學生沒有時段，課在 App 手動加
-- - pa_lessons 依時段產生（pa_generate_lessons），一個時段的一次＝一列（slot_id + slot_date 唯一）
-- - 狀態：scheduled（照常，過去的就算有上）／leave（學生請假，0 元）／cancelled（取消或調走，不算）
-- - 每月 5 號 00:00（台北）pa_lock_month 把上個月每堂的教室與鐘點費寫死、存月結，之後那個月不能再改
-- - 紀錄從 2026-12 開始
-- - pa_sync_lessons 停用（行事曆不再產生課；App 只拿 pa_calendar_events 做對照）

-- 1. 上課時段
create table public.pa_student_slots (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  student_id bigint not null references public.pa_students on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),      -- 0 = 週日
  start_time time not null,
  minutes smallint not null default 60,
  every_weeks smallint not null default 1 check (every_weeks in (1, 2)),  -- 1 每週、2 隔週
  start_date date not null default ((now() at time zone 'Asia/Taipei')::date),  -- 從哪天開始；隔週以它為基準
  end_date date,                                                   -- 停課或改時段時填上
  created_at timestamptz not null default now()
);
alter table public.pa_student_slots enable row level security;
create policy pa_student_slots_owner on public.pa_student_slots for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create index pa_student_slots_student on public.pa_student_slots (student_id);

-- 2. 每堂課：記住來自哪個時段的哪一天，鎖定時寫死教室與鐘點費
delete from public.pa_lessons;  -- 舊的課都是從行事曆自動來的，使用者還沒標過；依新時段重新產生
alter table public.pa_lessons drop constraint pa_lessons_status_check;
alter table public.pa_lessons add constraint pa_lessons_status_check check (status in ('scheduled', 'leave', 'cancelled'));
alter table public.pa_lessons
  add column slot_id bigint references public.pa_student_slots on delete set null,
  add column slot_date date,
  add column moved boolean not null default false,  -- 調過時間；改時段重排時不動它
  add column classroom text,                         -- 鎖定時寫入
  add column rate integer;                           -- 鎖定時寫入
create unique index pa_lessons_slot_occurrence on public.pa_lessons (slot_id, slot_date) where slot_id is not null;

-- 3. 月結（每月 5 號產生，之後那個月唯讀）
create table public.pa_lesson_months (
  user_id uuid not null references auth.users on delete cascade,
  month date not null,               -- 該月 1 號
  locked_at timestamptz not null default now(),
  lessons integer not null,          -- 有上的堂數
  leaves integer not null,
  salary integer not null,
  detail jsonb not null default '{}',  -- 各教室堂數與金額
  primary key (user_id, month)
);
alter table public.pa_lesson_months enable row level security;
create policy pa_lesson_months_read on public.pa_lesson_months for select to authenticated
  using (user_id = (select auth.uid()));

-- 4. 已鎖定的月份不能新增、修改、刪除課
create or replace function public.pa_lessons_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and exists (
    select 1 from pa_lesson_months m
    where m.user_id = old.user_id and m.month = date_trunc('month', old.start_at at time zone 'Asia/Taipei')::date
  ) then
    raise exception '這個月已經保存，不能再改';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and exists (
    select 1 from pa_lesson_months m
    where m.user_id = new.user_id and m.month = date_trunc('month', new.start_at at time zone 'Asia/Taipei')::date
  ) then
    raise exception '這個月已經保存，不能再改';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger pa_lessons_guard before insert or update or delete on public.pa_lessons
  for each row execute function public.pa_lessons_guard();

-- 5. 依時段產生某個月的課（重複呼叫不會重複產生；已鎖定或 2026-12 以前的月份不做）
create or replace function public.pa_generate_lessons(p_month date)
returns integer
language plpgsql
set search_path = public
as $$
declare
  m_start date := date_trunc('month', p_month)::date;
  m_end date := (date_trunc('month', p_month) + interval '1 month')::date;
  v_count integer;
begin
  if m_start < date '2026-12-01' then return 0; end if;
  if exists (select 1 from pa_lesson_months where user_id = auth.uid() and month = m_start) then return 0; end if;

  insert into pa_lessons (user_id, student_id, slot_id, slot_date, start_at, end_at)
  select sl.user_id, sl.student_id, sl.id, d::date,
         (d::date + sl.start_time) at time zone 'Asia/Taipei',
         (d::date + sl.start_time + make_interval(mins => sl.minutes)) at time zone 'Asia/Taipei'
  from pa_student_slots sl
  join pa_students s on s.id = sl.student_id and s.kind = 'student' and s.active
  cross join lateral generate_series(
    greatest(m_start, sl.start_date)::timestamp,
    least(m_end - 1, coalesce(sl.end_date, m_end - 1))::timestamp,
    interval '1 day') d
  where sl.user_id = auth.uid()
    and extract(dow from d) = sl.weekday
    and ((d::date - sl.start_date) / 7) % sl.every_weeks = 0
  on conflict (slot_id, slot_date) where slot_id is not null do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 6. 時段改了（新增、改時間、停掉）：刪掉這個時段還沒上、沒標過的課，再依新時段重排
create or replace function public.pa_reschedule_slot(p_slot bigint)
returns integer
language plpgsql
set search_path = public
as $$
declare
  m date;
  last_month date;
  v_total integer := 0;
begin
  delete from pa_lessons
  where slot_id = p_slot and user_id = auth.uid()
    and start_at > now() and status = 'scheduled' and not moved;

  -- 從這個月排到「已經排過的最遠月份」（至少到下個月）
  select greatest(
           (date_trunc('month', now() at time zone 'Asia/Taipei') + interval '1 month')::date,
           coalesce(max(date_trunc('month', start_at at time zone 'Asia/Taipei'))::date, date '2026-12-01'))
  into last_month
  from pa_lessons where user_id = auth.uid();

  m := date_trunc('month', now() at time zone 'Asia/Taipei')::date;
  while m <= last_month loop
    v_total := v_total + pa_generate_lessons(m);
    m := (m + interval '1 month')::date;
  end loop;
  return v_total;
end;
$$;

revoke execute on function public.pa_generate_lessons(date) from public, anon;
revoke execute on function public.pa_reschedule_slot(bigint) from public, anon;
grant execute on function public.pa_generate_lessons(date) to authenticated;
grant execute on function public.pa_reschedule_slot(bigint) to authenticated;

-- 7. 月結：寫死每堂的教室與鐘點費、存總數，之後那個月唯讀（排程用，App 不能呼叫）
create or replace function public.pa_lock_month(p_month date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  m_start date := date_trunc('month', p_month)::date;
  r record;
  v_out jsonb := '[]';
begin
  for r in select distinct user_id from pa_lessons
           where start_at >= (m_start::timestamp at time zone 'Asia/Taipei')
             and start_at < ((m_start + interval '1 month')::timestamp at time zone 'Asia/Taipei')
             and not exists (select 1 from pa_lesson_months x where x.user_id = pa_lessons.user_id and x.month = m_start)
  loop
    update pa_lessons l
    set classroom = s.classroom, rate = coalesce(t.rate, 0)
    from pa_students s
    left join pa_teach_rates t on t.user_id = s.user_id and t.classroom = s.classroom
    where s.id = l.student_id and l.user_id = r.user_id
      and l.start_at >= (m_start::timestamp at time zone 'Asia/Taipei')
      and l.start_at < ((m_start + interval '1 month')::timestamp at time zone 'Asia/Taipei');

    insert into pa_lesson_months (user_id, month, lessons, leaves, salary, detail)
    select r.user_id, m_start,
           count(*) filter (where status = 'scheduled'),
           count(*) filter (where status = 'leave'),
           coalesce(sum(rate) filter (where status = 'scheduled'), 0),
           coalesce((
             select jsonb_object_agg(c, jsonb_build_object('lessons', n, 'salary', amt))
             from (select coalesce(classroom, '未分類') c, count(*) n, sum(rate) amt
                   from pa_lessons
                   where user_id = r.user_id and status = 'scheduled'
                     and start_at >= (m_start::timestamp at time zone 'Asia/Taipei')
                     and start_at < ((m_start + interval '1 month')::timestamp at time zone 'Asia/Taipei')
                   group by 1) x), '{}')
    from pa_lessons
    where user_id = r.user_id
      and start_at >= (m_start::timestamp at time zone 'Asia/Taipei')
      and start_at < ((m_start + interval '1 month')::timestamp at time zone 'Asia/Taipei');

    v_out := v_out || jsonb_build_object('user_id', r.user_id, 'month', m_start);
  end loop;
  return v_out;
end;
$$;
revoke execute on function public.pa_lock_month(date) from public, anon, authenticated;
grant execute on function public.pa_lock_month(date) to service_role;

-- 每月 5 號 00:00（台北）＝ 4 號 16:00 UTC，鎖定上個月
select cron.schedule(
  'pa-lessons-lock-month',
  '0 16 4 * *',
  $$ select public.pa_lock_month((date_trunc('month', now() at time zone 'Asia/Taipei') - interval '1 month')::date); $$
);

-- 8. 行事曆不再產生課（pa-calendar-sync 還會呼叫它，改成什麼都不做）
create or replace function public.pa_sync_lessons()
returns jsonb
language sql
security definer
set search_path = public
as $$ select jsonb_build_object('disabled', true, 'reason', '課表改由 App 的學生時段產生，行事曆只當參考'); $$;
