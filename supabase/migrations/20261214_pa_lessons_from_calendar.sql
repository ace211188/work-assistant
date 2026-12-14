-- 教課紀錄 v3：課表照 Apple「教課」行事曆自動判斷
--
-- 學生的固定時段（pa_student_slots）＝「本來該上的課」；行事曆＝「實際排的課」。每次同步拿兩邊比：
--   同一學生、同一時間有行程                → 照常（標題有「請假」→ 學生請假）
--   時段的課不見了，前後 7 天內多一堂同學生的行程 → 調課（那堂改到行程的時間）
--   行事曆多出來、對不到時段的課             → 約課
--   時段的課不見了、也沒有調到別天            → 那天行事曆還有別的課＝學生請假；整天都沒課＝老師請假／停課（取消，不算請假率）
--   行事曆上沒看過的名字                    → 自動加成學生（教室空著，App 會問）
-- 使用者在 App 動過的課（pinned）不再被行事曆改；可以在 App 按「改回照行事曆」。
-- 只比「7 天前到下個月底」（行事曆同步的範圍），已保存的月份不動。
-- pa-calendar-sync 每 30 分鐘同步完呼叫 pa_sync_lessons()；App 打開時呼叫 pa_reconcile_lessons()。

alter table public.pa_lessons add column pinned boolean not null default false;
-- 使用者已經動過的課（請假、取消、調課、編輯過）固定，不讓行事曆改
update public.pa_lessons set pinned = true
where status <> 'scheduled' or moved or updated_at > created_at + interval '1 minute';

-- 1. 依時段產生某位使用者某個月的課（內部用）
create or replace function public.pa_generate_lessons_for(p_user uuid, p_month date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  m_start date := date_trunc('month', p_month)::date;
  m_end date := (date_trunc('month', p_month) + interval '1 month')::date;
  v_count integer;
begin
  if p_user is null or m_start < date '2026-12-01' then return 0; end if;
  if exists (select 1 from pa_lesson_months where user_id = p_user and month = m_start) then return 0; end if;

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
  where sl.user_id = p_user
    and extract(dow from d) = sl.weekday
    and ((d::date - sl.start_date) / 7) % sl.every_weeks = 0
  on conflict (slot_id, slot_date) where slot_id is not null do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.pa_generate_lessons_for(uuid, date) from public, anon, authenticated;

-- App 用：只能排自己的（改成 security definer，原本的先刪掉）
drop function public.pa_generate_lessons(date);
create function public.pa_generate_lessons(p_month date)
returns integer
language sql
security definer
set search_path = public
as $$ select public.pa_generate_lessons_for(auth.uid(), p_month); $$;
revoke execute on function public.pa_generate_lessons(date) from public, anon;
grant execute on function public.pa_generate_lessons(date) to authenticated;

-- 2. 拿行事曆比對（內部用）
create or replace function public.pa_reconcile_lessons_for(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Taipei')::date;
  v_from date := greatest(v_today - 7, date '2026-12-01');
  v_to date := (date_trunc('month', v_today) + interval '2 month')::date;  -- 下下個月 1 號（不含）
  v_from_ts timestamptz;
  v_to_ts timestamptz;
  rec record;
  v_lid bigint;
  n_moved integer := 0;
  n_extra integer := 0;
  n_leave integer := 0;
  n_off integer := 0;
  n_new integer := 0;
begin
  if p_user is null then return null; end if;
  -- 已保存的月份不動
  v_from := greatest(v_from, coalesce((select (max(month) + interval '1 month')::date from pa_lesson_months where user_id = p_user), v_from));
  if v_from >= v_to then return jsonb_build_object('skipped', 'locked'); end if;
  v_from_ts := v_from::timestamp at time zone 'Asia/Taipei';
  v_to_ts := v_to::timestamp at time zone 'Asia/Taipei';

  -- 這段期間行事曆一堂課都沒有，多半是同步出問題：不動，免得課全被當成請假
  if not exists (
    select 1 from pa_calendar_events
    where user_id = p_user and source = 'apple' and calendar_name = '教課' and cancelled_at is null
      and start_at >= v_from_ts and start_at < v_to_ts
  ) then
    return jsonb_build_object('skipped', 'no calendar events');
  end if;

  -- 時段的課先排好
  perform pa_generate_lessons_for(p_user, v_from);
  perform pa_generate_lessons_for(p_user, v_today);
  perform pa_generate_lessons_for(p_user, (v_today + interval '1 month')::date);

  -- 沒看過的名字加成學生（教室空著，App 會問是哪間、或不是學生）
  insert into pa_students (user_id, name)
  select distinct p_user, t
  from (
    select trim(replace(title, '請假', '')) t from pa_calendar_events
    where user_id = p_user and source = 'apple' and calendar_name = '教課' and cancelled_at is null and not all_day
      and start_at >= v_from_ts and start_at < v_to_ts
  ) x
  where t <> '' and not exists (select 1 from pa_students s where s.user_id = p_user and (s.name = x.t or x.t = any(s.aliases)))
  on conflict (user_id, name) do nothing;
  get diagnostics n_new = row_count;

  -- 這段期間的學生行程
  drop table if exists _pa_ev;
  create temp table _pa_ev as
  select e.id eid, e.external_id, e.start_at, coalesce(e.end_at, e.start_at + interval '1 hour') end_at,
         (e.start_at at time zone 'Asia/Taipei')::date d, s.id sid, e.title like '%請假%' is_leave, null::bigint lid
  from pa_calendar_events e
  join pa_students s on s.user_id = e.user_id and s.kind = 'student'
    and (s.name = trim(replace(e.title, '請假', '')) or trim(replace(e.title, '請假', '')) = any(s.aliases))
  where e.user_id = p_user and e.source = 'apple' and e.calendar_name = '教課' and e.cancelled_at is null and not e.all_day
    and e.start_at >= v_from_ts and e.start_at < v_to_ts;

  -- 沒被使用者動過的課先回到「照時段、照常」，約課先拿掉，下面重新判斷
  delete from pa_lessons
  where user_id = p_user and not pinned and slot_id is null and start_at >= v_from_ts and start_at < v_to_ts;
  update pa_lessons l
  set start_at = (l.slot_date + sl.start_time) at time zone 'Asia/Taipei',
      end_at = (l.slot_date + sl.start_time + make_interval(mins => sl.minutes)) at time zone 'Asia/Taipei',
      status = 'scheduled', moved = false, note = null, external_id = null
  from pa_student_slots sl
  where sl.id = l.slot_id and l.user_id = p_user and not l.pinned and l.slot_date >= v_from and l.slot_date < v_to;

  -- (a) 同一學生、同一時間：對上（使用者動過的課也算對上，只是不改它）
  update _pa_ev ev set lid = l.id
  from pa_lessons l
  where l.user_id = p_user and l.student_id = ev.sid and l.start_at = ev.start_at;
  update pa_lessons l
  set status = case when ev.is_leave then 'leave' else 'scheduled' end,
      note = case when ev.is_leave then '行事曆寫請假' end,
      external_id = ev.external_id
  from _pa_ev ev
  where ev.lid = l.id and not l.pinned;
  select count(*) into n_leave from _pa_ev ev join pa_lessons l on l.id = ev.lid where ev.is_leave and not l.pinned;

  -- (b) 對不上的行程：前後 7 天內有同學生沒對上的時段課 → 調課；沒有 → 約課
  for rec in select * from _pa_ev where lid is null order by start_at loop
    select l.id into v_lid
    from pa_lessons l
    where l.user_id = p_user and l.student_id = rec.sid and not l.pinned and l.slot_id is not null
      and l.slot_date >= v_from and l.slot_date < v_to
      and abs(l.slot_date - rec.d) <= 7
      and not exists (select 1 from _pa_ev x where x.lid = l.id)
    order by abs(l.slot_date - rec.d), l.slot_date
    limit 1;

    if v_lid is not null then
      update pa_lessons
      set start_at = rec.start_at, end_at = rec.end_at, moved = true, external_id = rec.external_id,
          status = case when rec.is_leave then 'leave' else 'scheduled' end,
          note = case when rec.is_leave then '行事曆調課、寫請假' else '行事曆調課' end
      where id = v_lid;
      n_moved := n_moved + 1;
    else
      insert into pa_lessons (user_id, student_id, start_at, end_at, status, note, external_id)
      values (p_user, rec.sid, rec.start_at, rec.end_at, case when rec.is_leave then 'leave' else 'scheduled' end, '約課', rec.external_id)
      on conflict do nothing
      returning id into v_lid;
      n_extra := n_extra + 1;
    end if;
    update _pa_ev set lid = v_lid where eid = rec.eid;
  end loop;

  -- (c) 時段的課不見了、也沒調到別天：那天還有別的學生行程＝學生請假；整天沒課＝老師請假或停課
  with miss as (
    select l.id, l.slot_date from pa_lessons l
    where l.user_id = p_user and not l.pinned and l.slot_id is not null
      and l.slot_date >= v_from and l.slot_date < v_to
      and not exists (select 1 from _pa_ev x where x.lid = l.id)
  )
  update pa_lessons l
  set status = case when exists (select 1 from _pa_ev x where x.d = miss.slot_date) then 'leave' else 'cancelled' end,
      note = case when exists (select 1 from _pa_ev x where x.d = miss.slot_date) then '行事曆沒有這堂' else '行事曆這天沒課' end
  from miss
  where miss.id = l.id;

  select count(*) filter (where status = 'leave' and note = '行事曆沒有這堂'), count(*) filter (where status = 'cancelled')
  into v_lid, n_off
  from pa_lessons where user_id = p_user and not pinned and slot_date >= v_from and slot_date < v_to;

  drop table if exists _pa_ev;
  return jsonb_build_object('from', v_from, 'to', v_to, 'moved', n_moved, 'extra', n_extra,
                            'leave_title', n_leave, 'leave_missing', v_lid, 'off', n_off, 'new_students', n_new);
end;
$$;
revoke execute on function public.pa_reconcile_lessons_for(uuid) from public, anon, authenticated;

-- App 用：只比對自己的
create or replace function public.pa_reconcile_lessons()
returns jsonb
language sql
security definer
set search_path = public
as $$ select public.pa_reconcile_lessons_for(auth.uid()); $$;
revoke execute on function public.pa_reconcile_lessons() from public, anon;
grant execute on function public.pa_reconcile_lessons() to authenticated;

-- 3. pa-calendar-sync 同步完呼叫：每位使用者都比一次
create or replace function public.pa_sync_lessons()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_out jsonb := '{}';
begin
  for r in select distinct user_id from pa_students loop
    v_out := v_out || jsonb_build_object(r.user_id::text, pa_reconcile_lessons_for(r.user_id));
  end loop;
  return v_out;
end;
$$;
revoke execute on function public.pa_sync_lessons() from public, anon, authenticated;
grant execute on function public.pa_sync_lessons() to service_role;

-- 4. 行事曆自動加進來的名字（教室空著）若像培訓、開會，直接當成「不是學生」
create or replace function public.pa_students_auto_ignore()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.classroom is null and new.name ~ '(老師|培訓|會議|開會)' then
    new.kind := 'ignore';
  end if;
  return new;
end;
$$;
create trigger pa_students_auto_ignore before insert on public.pa_students
  for each row execute function public.pa_students_auto_ignore();
