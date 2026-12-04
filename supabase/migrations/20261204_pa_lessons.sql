-- 教課紀錄：學生清單、每堂課、兩間教室的鐘點費
-- 課從 Apple「教課」行事曆自動來（pa_sync_lessons，由 pa-calendar-sync 每 30 分鐘同步完呼叫），
-- 使用者只需要在 App 裡標「請假」。過去沒標的課一律當作有上。

create table public.pa_students (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  aliases text[] not null default '{}',          -- 行事曆上的其他寫法（惠琪→惠琦）
  classroom text check (classroom in ('序曲', '領域')),  -- null = 還沒分類，App 會問
  kind text not null default 'student' check (kind in ('student', 'ignore')),  -- ignore = 不是學生（培訓、開會）
  active boolean not null default true,
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table public.pa_lessons (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  student_id bigint not null references public.pa_students on delete cascade,
  start_at timestamptz not null,
  end_at timestamptz,
  -- scheduled：照常（過去的就是有上）；leave：學生請假，0 元；
  -- gone：未來的課從行事曆不見了，等使用者確認是請假還是調課
  status text not null default 'scheduled' check (status in ('scheduled', 'leave', 'gone')),
  external_id text,                               -- Apple 行事曆的 uid；手動新增的課為 null
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, external_id, start_at)
);

create table public.pa_teach_rates (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  classroom text not null check (classroom in ('序曲', '領域')),
  rate integer,                                   -- 一堂的鐘點費（元）
  primary key (user_id, classroom)
);

do $$
declare t text;
begin
  foreach t in array array['pa_students', 'pa_lessons', 'pa_teach_rates'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
      t || '_owner', t);
  end loop;
end;
$$;

create index pa_lessons_user_start on public.pa_lessons (user_id, start_at);
create index pa_lessons_student on public.pa_lessons (student_id);

-- 把 Apple「教課」行事曆變成上課紀錄
create or replace function public.pa_sync_lessons()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new int;
  v_upserted int;
  v_gone int;
begin
  -- 行事曆標題去掉「請假」就是學生名字；標題有「請假」的那堂直接記成請假
  drop table if exists _ev;
  create temp table _ev on commit drop as
  select e.user_id, e.external_id, e.start_at, e.end_at,
         btrim(replace(e.title, '請假', '')) as name,
         position('請假' in e.title) > 0 as is_leave
  from pa_calendar_events e
  where e.source = 'apple' and e.calendar_name = '教課' and not e.all_day
    and e.cancelled_at is null and btrim(replace(coalesce(e.title, ''), '請假', '')) <> '';

  -- 1. 沒看過的名字先加進學生清單；Google 教室行事曆有「名字…宇群」的就是序曲，其他留給使用者分類
  with names as (select distinct user_id, name from _ev),
  ins as (
    insert into pa_students (user_id, name, classroom)
    select n.user_id, n.name,
      case when exists (
        select 1 from pa_calendar_events g
        where g.user_id = n.user_id and g.source = 'google'
          and g.title like '%' || n.name || '%' and g.title like '%宇群%'
      ) then '序曲' end
    from names n
    where not exists (
      select 1 from pa_students s
      where s.user_id = n.user_id and (s.name = n.name or n.name = any (s.aliases))
    )
    on conflict (user_id, name) do nothing
    returning 1
  )
  select count(*) into v_new from ins;

  -- 2. 建立或更新每一堂課（不動使用者標的請假，除非行事曆標題本身寫了請假）
  with matched as (
    select distinct on (ev.user_id, ev.external_id, ev.start_at)
           ev.user_id, ev.external_id, ev.start_at, ev.end_at, ev.is_leave, s.id as student_id
    from _ev ev
    join pa_students s on s.user_id = ev.user_id and (s.name = ev.name or ev.name = any (s.aliases))
    where s.kind = 'student'
    order by ev.user_id, ev.external_id, ev.start_at, (s.name = ev.name) desc, s.id
  ),
  up as (
    insert into pa_lessons (user_id, student_id, start_at, end_at, external_id, status)
    select user_id, student_id, start_at, end_at, external_id,
           case when is_leave then 'leave' else 'scheduled' end
    from matched
    on conflict (user_id, external_id, start_at) do update
      set student_id = excluded.student_id,
          end_at = excluded.end_at,
          status = case when excluded.status = 'leave' then 'leave'
                        when pa_lessons.status = 'gone' then 'scheduled'
                        else pa_lessons.status end,
          updated_at = now()
      where pa_lessons.student_id is distinct from excluded.student_id
         or pa_lessons.end_at is distinct from excluded.end_at
         or pa_lessons.status = 'gone'
         or (excluded.status = 'leave' and pa_lessons.status <> 'leave')
    returning 1
  )
  select count(*) into v_upserted from up;

  -- 3. 還沒上的課如果從行事曆消失，標成 gone 讓使用者確認（請假或調課）
  with g as (
    update pa_lessons l set status = 'gone', updated_at = now()
    where l.external_id is not null and l.status = 'scheduled' and l.start_at > now()
      and not exists (
        select 1 from _ev ev
        where ev.user_id = l.user_id and ev.external_id = l.external_id and ev.start_at = l.start_at
      )
    returning 1
  )
  select count(*) into v_gone from g;

  return jsonb_build_object('new_students', v_new, 'upserted', v_upserted, 'gone', v_gone);
end;
$$;

revoke execute on function public.pa_sync_lessons() from public, anon, authenticated;
grant execute on function public.pa_sync_lessons() to service_role;
