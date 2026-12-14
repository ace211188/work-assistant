"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { supabase } from "@/lib/supabase";
import { dateLabel, hhmm, taipeiDate, taipeiDateOf } from "@/lib/time";
import type { CalendarEvent, Classroom, Lesson, LessonMonth, Student, StudentSlot, TeachRate } from "@/lib/types";
import Masthead from "./Masthead";

const CLASSROOMS: Classroom[] = ["序曲", "領域"];
const MONTH_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEK_HEAD = ["日", "一", "二", "三", "四", "五", "六"];
const FIRST_MONTH = "2026-12"; // 紀錄從 2026 年 12 月開始

const money = (n: number) => `NT$ ${n.toLocaleString("en-US")}`;
const pct = (leave: number, total: number) => (total ? `${Math.round((leave / total) * 100)}%` : "—");
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const slotLabel = (sl: StudentSlot) => `${sl.every_weeks === 2 ? "隔週" : "每週"}${WEEK_HEAD[sl.weekday]} ${sl.start_time.slice(0, 5)}`;
const weekdayOf = (date: string) => new Date(`${date}T12:00:00+08:00`).getDay();
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

function fail(error: { message: string } | null) {
  if (error) alert(error.message.includes("保存") ? "這個月已經保存，不能再改。" : `沒有存成功：${error.message}`);
  return !!error;
}

// 教課：學生的固定時段＝本來該上的課，Apple「教課」行事曆＝實際排的課，資料庫每 30 分鐘拿兩邊比，
// 自動判斷照常／請假／調課／約課（pa_reconcile_lessons）；在 App 手動改過的課以 App 為準（pinned）。
// 每月 5 號 00:00 保存上個月（教室、鐘點費寫死），之後那個月不能再改。
// 一頁看完：薪水與請假率 → 新名字確認 → 月曆 → 點一天：請假／調課／取消 → 學生清單與時段 → 鐘點費
export default function Lessons() {
  const [month, setMonth] = useState(() => {
    const m = taipeiDate().slice(0, 7);
    return m < FIRST_MONTH ? FIRST_MONTH : m;
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [slots, setSlots] = useState<StudentSlot[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [months, setMonths] = useState<LessonMonth[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [rates, setRates] = useState<TeachRate[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(0); // 「已經上過」的分界，每次載入時更新

  const reload = useCallback(async () => {
    // 這個月的課依時段排出來（排過的不會重複；已保存的月份不動），再拿行事曆比一次
    await supabase.rpc("pa_generate_lessons", { p_month: `${month}-01` });
    await supabase.rpc("pa_reconcile_lessons");
    const [s, sl, l, mo, ev, r] = await Promise.all([
      supabase.from("pa_students").select("*").eq("kind", "student").order("name"),
      supabase.from("pa_student_slots").select("*").order("start_date"),
      supabase.from("pa_lessons").select("*").order("start_at"),
      supabase.from("pa_lesson_months").select("*"),
      supabase
        .from("pa_calendar_events")
        .select("*")
        .eq("source", "apple")
        .eq("calendar_name", "教課")
        .gte("start_at", `${month}-01T00:00:00+08:00`)
        .lt("start_at", `${shiftMonth(month, 1)}-01T00:00:00+08:00`),
      supabase.from("pa_teach_rates").select("*"),
    ]);
    setStudents((s.data as Student[]) ?? []);
    setSlots((sl.data as StudentSlot[]) ?? []);
    setLessons((l.data as Lesson[]) ?? []);
    setMonths((mo.data as LessonMonth[]) ?? []);
    setEvents((ev.data as CalendarEvent[]) ?? []);
    setRates((r.data as TeachRate[]) ?? []);
    setNow(Date.now());
    setLoaded(true);
  }, [month]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload();
    const onFocus = () => reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload]);

  const byId = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const rateOf = useCallback(
    (studentId: number) => {
      const c = byId.get(studentId)?.classroom;
      return c ? rates.find((r) => r.classroom === c)?.rate ?? null : null;
    },
    [byId, rates]
  );
  // 已保存的課用當時寫死的教室與鐘點費
  const lessonRate = (l: Lesson) => (l.rate ?? rateOf(l.student_id)) ?? 0;
  const lessonRoom = (l: Lesson) => l.classroom ?? byId.get(l.student_id)?.classroom ?? null;

  // ---- 動作 ----
  // 在 App 改過的課固定下來（pinned），行事曆同步不再改它
  async function patchLesson(l: Lesson, change: Partial<Lesson>) {
    const patch = { pinned: true, ...change };
    setLessons((prev) => prev.map((x) => (x.id === l.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from("pa_lessons").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", l.id);
    if (fail(error)) reload();
  }
  // 老師請假或教室停課：這天還照常的課全部取消
  async function dayOff(list: Lesson[], note: string) {
    const ids = list.filter((l) => l.status === "scheduled").map((l) => l.id);
    if (!ids.length) return;
    setLessons((prev) => prev.map((x) => (ids.includes(x.id) ? { ...x, status: "cancelled", note, pinned: true } : x)));
    const { error } = await supabase
      .from("pa_lessons")
      .update({ status: "cancelled", note, pinned: true, updated_at: new Date().toISOString() })
      .in("id", ids);
    if (fail(error)) reload();
  }
  async function moveLesson(l: Lesson, date: string, time: string) {
    const start = new Date(`${date}T${time}:00+08:00`);
    const length = l.end_at ? Date.parse(l.end_at) - Date.parse(l.start_at) : 3600000;
    await patchLesson(l, { start_at: start.toISOString(), end_at: new Date(start.getTime() + length).toISOString(), moved: true });
    reload();
  }
  async function dropLesson(l: Lesson) {
    setLessons((prev) => prev.filter((x) => x.id !== l.id));
    const { error } = await supabase.from("pa_lessons").delete().eq("id", l.id);
    if (fail(error)) reload();
  }
  // 約課、補課、單次加課：不屬於固定時段的課
  async function addLesson(studentId: number, date: string, time: string) {
    const start = new Date(`${date}T${time}:00+08:00`);
    const { error } = await supabase.from("pa_lessons").insert({
      student_id: studentId,
      start_at: start.toISOString(),
      end_at: new Date(start.getTime() + 3600000).toISOString(),
      status: "scheduled",
      note: "約課",
      pinned: true,
    });
    if (!fail(error)) reload();
    return !error;
  }
  // 手動改過的課交回給行事曆判斷
  async function unpin(l: Lesson) {
    const { error } = await supabase.from("pa_lessons").update({ pinned: false }).eq("id", l.id);
    if (fail(error)) return;
    await supabase.rpc("pa_reconcile_lessons");
    reload();
  }
  // 行事曆上的新名字：另一種寫法 → 記成別名、課交給正確的學生
  async function mergeInto(from: Student, to: Student) {
    const { error } = await supabase.from("pa_students").update({ aliases: [...new Set([...to.aliases, from.name])] }).eq("id", to.id);
    if (fail(error)) return;
    await supabase.from("pa_lessons").update({ student_id: to.id }).eq("student_id", from.id);
    await supabase.from("pa_students").delete().eq("id", from.id);
    await supabase.rpc("pa_reconcile_lessons");
    reload();
  }
  async function notStudent(s: Student) {
    const { error } = await supabase.from("pa_students").update({ kind: "ignore" }).eq("id", s.id);
    if (fail(error)) return;
    await supabase.from("pa_lessons").delete().eq("student_id", s.id).eq("pinned", false);
    reload();
  }
  async function updateStudent(id: number, patch: Partial<Student>) {
    setStudents((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    const { error } = await supabase.from("pa_students").update(patch).eq("id", id);
    if (fail(error)) return reload();
    // 停課：之後還沒上的課拿掉；復課：照時段排回來
    if ("active" in patch) {
      for (const sl of slots.filter((x) => x.student_id === id)) await supabase.rpc("pa_reschedule_slot", { p_slot: sl.id });
      reload();
    }
  }
  async function deleteStudent(s: Student) {
    const { error } = await supabase.from("pa_students").delete().eq("id", s.id);
    if (!fail(error)) reload();
  }
  // 新增時段（可取代原本的時段：舊的在新時段開始前一天結束）
  async function addSlot(studentId: number, date: string, time: string, every: 1 | 2, replace: boolean) {
    if (replace) {
      for (const old of slots.filter((x) => x.student_id === studentId && (!x.end_date || x.end_date >= date))) {
        await supabase.from("pa_student_slots").update({ end_date: addDays(date, -1) }).eq("id", old.id);
        await supabase.rpc("pa_reschedule_slot", { p_slot: old.id });
      }
    }
    const { data, error } = await supabase
      .from("pa_student_slots")
      .insert({ student_id: studentId, weekday: weekdayOf(date), start_time: time, every_weeks: every, start_date: date })
      .select("id")
      .single();
    if (fail(error)) return false;
    if (data) await supabase.rpc("pa_reschedule_slot", { p_slot: (data as { id: number }).id });
    reload();
    return true;
  }
  async function endSlot(sl: StudentSlot) {
    const { error } = await supabase.from("pa_student_slots").update({ end_date: taipeiDate() }).eq("id", sl.id);
    if (fail(error)) return;
    await supabase.rpc("pa_reschedule_slot", { p_slot: sl.id });
    reload();
  }
  async function addStudent(name: string, classroom: Classroom, first: { date: string; time: string; every: 1 | 2 } | null) {
    const { data, error } = await supabase.from("pa_students").insert({ name, classroom }).select("id").single();
    if (fail(error)) return false;
    if (first && data) return addSlot((data as { id: number }).id, first.date, first.time, first.every, false);
    reload();
    return true;
  }
  async function saveRate(classroom: Classroom, rate: number | null) {
    setRates((prev) => [...prev.filter((r) => r.classroom !== classroom), { classroom, rate }]);
    const { error } = await supabase.from("pa_teach_rates").upsert({ classroom, rate }, { onConflict: "user_id,classroom" });
    if (fail(error)) reload();
  }

  // ---- 統計 ----
  const today = taipeiDate();
  const saved = months.find((x) => x.month.startsWith(month)) ?? null;
  const past = (l: Lesson) => new Date(l.start_at).getTime() <= now;
  const inMonth = lessons.filter((l) => taipeiDateOf(l.start_at).startsWith(month));
  const monthLessons = inMonth.filter((l) => l.status !== "cancelled");
  const counted = monthLessons.filter((l) => l.status === "scheduled");
  const taught = counted.filter(past);
  const monthLeave = monthLessons.filter((l) => l.status === "leave").length;
  const sum = (list: Lesson[]) => list.reduce((n, l) => n + lessonRate(l), 0);

  // 請假率＝請假堂數 ÷（已經過去的課＋請假），還沒上的課不算進分母
  const happened = lessons.filter((l) => l.status === "leave" || (l.status === "scheduled" && past(l)));
  const allLeave = happened.filter((l) => l.status === "leave").length;
  const perStudent = new Map<number, { total: number; leave: number }>();
  for (const l of happened) {
    const s = perStudent.get(l.student_id) ?? { total: 0, leave: 0 };
    s.total += 1;
    if (l.status === "leave") s.leave += 1;
    perStudent.set(l.student_id, s);
  }

  // 每天的課（月曆只畫沒取消的；當天清單連取消的也列出來，可以恢復）
  const byDate = new Map<string, Lesson[]>();
  for (const l of inMonth) {
    const d = taipeiDateOf(l.start_at);
    byDate.set(d, [...(byDate.get(d) ?? []), l]);
  }

  // ---- 行事曆對照 ----
  const studentOf = useCallback(
    (title: string | null) => {
      const t = (title ?? "").replace(/請假/g, "").trim();
      return students.find((s) => s.name === t || s.aliases.includes(t)) ?? null;
    },
    [students]
  );
  // 行事曆只保留最近兩週以後的事件，更早的日子不比
  const compareFrom = taipeiDate(-13);
  const diffs = new Map<string, { onlyCal: CalendarEvent[]; onlyApp: Set<number>; calLeave: Set<number> }>();
  for (const [date, list] of byDate) {
    if (date < compareFrom) continue;
    diffs.set(date, { onlyCal: [], onlyApp: new Set(list.filter((l) => l.status !== "cancelled").map((l) => l.id)), calLeave: new Set() });
  }
  for (const e of events) {
    if (e.all_day) continue;
    const date = taipeiDateOf(e.start_at);
    if (date < compareFrom) continue;
    const d = diffs.get(date) ?? { onlyCal: [], onlyApp: new Set<number>(), calLeave: new Set<number>() };
    diffs.set(date, d);
    const s = studentOf(e.title);
    // 取消的課也算對上：App 已經處理過（例如老師請假、音樂會），行事曆還留著不用再提醒
    const hit = (byDate.get(date) ?? []).find((l) => l.student_id === s?.id && hhmm(l.start_at) === hhmm(e.start_at));
    if (hit) {
      d.onlyApp.delete(hit.id);
      if ((e.title ?? "").includes("請假") && hit.status === "scheduled") d.calLeave.add(hit.id);
    } else if (s) {
      // 對不到學生名字的事件（例如培訓）不算差異
      d.onlyCal.push(e);
    }
  }
  const diffDays = new Set([...diffs].filter(([, d]) => d.onlyCal.length || d.onlyApp.size || d.calLeave.size).map(([date]) => date));

  const [y, m] = month.split("-").map(Number);
  const day = selected?.startsWith(month) ? selected : today.startsWith(month) ? today : null;
  const dayLessons = day ? byDate.get(day) ?? [] : [];
  const dayDiff = day ? diffs.get(day) : undefined;
  const roster = students.filter((s) => s.classroom);
  const unsorted = students.filter((s) => !s.classroom);
  // 這個月還沒保存、而且已經過完：下個月 5 號保存
  const saveOn = `${shiftMonth(month, 1)}-05`;

  return (
    <div>
      <Masthead
        title="Lessons"
        subtitle={`${MONTH_EN[m - 1]} ${y}`}
        aside={
          <button
            onClick={() => document.getElementById("students")?.scrollIntoView({ behavior: "smooth", block: "start" })}
            className="btn-quiet mb-1 shrink-0 text-[14px]"
          >
            學生清單
          </button>
        }
      />

      <div className="card mt-6">
        {saved ? (
          <>
            <p className="meta">這個月薪水（已保存）</p>
            <p className="num mt-1 font-[family-name:var(--font-garamond)] text-[34px] leading-none">{money(saved.salary)}</p>
          </>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <p className="meta">{month === today.slice(0, 7) ? "到今天為止" : month < today.slice(0, 7) ? "這個月" : "已上"}</p>
              <p className="num mt-1 font-[family-name:var(--font-garamond)] text-[30px] leading-none">{money(sum(taught))}</p>
            </div>
            <div>
              <p className="meta">本月預估</p>
              <p className="num mt-1 font-[family-name:var(--font-garamond)] text-[30px] leading-none">{money(sum(counted))}</p>
            </div>
          </div>
        )}
        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
          <div>
            <p className="meta">本月請假率</p>
            <p className="num text-[20px]">{pct(monthLeave, monthLeave + taught.length)}</p>
          </div>
          <div>
            <p className="meta">總請假率</p>
            <p className="num text-[20px]">{pct(allLeave, happened.length)}</p>
          </div>
        </div>
      </div>
      <p className="meta mt-2 px-1">
        已上 {taught.length} 堂（{money(sum(taught))}）・還有 {counted.length - taught.length} 堂・請假 {monthLeave} 堂
      </p>
      <p className="meta mt-1 px-1">
        {saved
          ? `${md(taipeiDateOf(saved.locked_at))} 已保存，這個月不能再改。`
          : month < today.slice(0, 7) || today >= `${month}-25`
            ? `${md(saveOn)} 00:00 會保存這個月，之後就不能改。`
            : "照 Apple「教課」行事曆自動判斷請假、調課、約課；在 App 改過的課以 App 為準。"}
      </p>
      {unsorted.length > 0 && (
        <NewNames unsorted={unsorted} roster={roster} onClassroom={(s, c) => updateStudent(s.id, { classroom: c })} onIgnore={notStudent} onMerge={mergeInto} />
      )}
      {diffDays.size > 0 && (
        <p className="meta mt-1 px-1">
          行事曆和 App 有 {diffDays.size} 天不一樣（日期下有點），點進去看。
        </p>
      )}

      <MonthGrid
        month={month}
        today={today}
        selected={day}
        byDate={byDate}
        byId={byId}
        rateOf={lessonRate}
        roomOf={lessonRoom}
        diffDays={diffDays}
        canPrev={month > FIRST_MONTH}
        onSelect={setSelected}
        onMonth={(delta) => {
          setMonth(shiftMonth(month, delta));
          setSelected(null);
        }}
      />
      {loaded && monthLessons.length === 0 && <p className="meta mt-3 px-1">這個月還沒有課。學生清單裡的固定時段和 Apple「教課」行事曆上的課會自動排進來。</p>}

      {day && (
        <DayPanel
          key={day}
          day={day}
          lessons={dayLessons}
          diff={dayDiff}
          locked={!!saved}
          byId={byId}
          roomOf={lessonRoom}
          studentOf={studentOf}
          onPatch={patchLesson}
          onDayOff={dayOff}
          onUnpin={unpin}
          onMove={moveLesson}
          onDrop={dropLesson}
          onAdd={addLesson}
          roster={roster.filter((s) => s.active)}
        />
      )}

      <Roster
        students={roster}
        slots={slots}
        stats={perStudent}
        today={today}
        onUpdate={updateStudent}
        onDelete={deleteStudent}
        onAddSlot={addSlot}
        onEndSlot={endSlot}
        onAdd={addStudent}
      />
      <Rates rates={rates} onSave={saveRate} />
    </div>
  );
}

// 月曆：每格列出當天每一堂課（名字、教室、這堂多少錢）；行事曆對不上的日子在日期下加一點
function MonthGrid({
  month,
  today,
  selected,
  byDate,
  byId,
  rateOf,
  roomOf,
  diffDays,
  canPrev,
  onSelect,
  onMonth,
}: {
  month: string;
  today: string;
  selected: string | null;
  byDate: Map<string, Lesson[]>;
  byId: Map<number, Student>;
  rateOf: (l: Lesson) => number;
  roomOf: (l: Lesson) => Classroom | null;
  diffDays: Set<string>;
  canPrev: boolean;
  onSelect: (d: string) => void;
  onMonth: (delta: number) => void;
}) {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array<null>(first).fill(null),
    ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
  ];

  return (
    <div className="card mt-6 px-2 pb-2 pt-1">
      <div className="flex items-center justify-between">
        <button
          onClick={() => onMonth(-1)}
          disabled={!canPrev}
          aria-label="上個月"
          className="flex h-11 w-11 items-center justify-center disabled:opacity-30"
        >
          <IconChevronLeft size={22} stroke={1.75} />
        </button>
        <p className="font-[family-name:var(--font-garamond)] text-[20px] font-medium">
          {MONTH_EN[m - 1]} <span className="num">{y}</span>
        </p>
        <button onClick={() => onMonth(1)} aria-label="下個月" className="flex h-11 w-11 items-center justify-center">
          <IconChevronRight size={22} stroke={1.75} />
        </button>
      </div>
      <div className="grid grid-cols-7 border-b border-line pb-1 text-center">
        {WEEK_HEAD.map((w) => (
          <span key={w} className="meta">
            {w}
          </span>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7">
        {cells.map((date, i) => {
          if (!date) return <span key={`b${i}`} />;
          const list = (byDate.get(date) ?? []).filter((l) => l.status !== "cancelled");
          const isSel = date === selected;
          const isToday = date === today;
          const differs = diffDays.has(date);
          return (
            <button
              key={date}
              onClick={() => onSelect(date)}
              aria-pressed={isSel}
              aria-label={`${dateLabel(date)}：${list.length ? list.map((l) => byId.get(l.student_id)?.name).join("、") : "沒有課"}${differs ? "，和行事曆不一樣" : ""}`}
              className={`flex min-h-[78px] min-w-0 flex-col items-stretch gap-[2px] rounded-[4px] px-[2px] pb-1 pt-1 md:min-h-[110px] md:px-1 transition-transform active:scale-95 ${
                isSel ? "bg-fg text-ink" : ""
              }`}
            >
              <span
                className={`num relative mx-auto mb-[2px] flex h-6 w-6 items-center justify-center rounded-full text-[14px] ${
                  isToday && !isSel ? "border border-fg" : ""
                }`}
              >
                {Number(date.slice(8))}
                {differs && <span className={`absolute -bottom-[3px] h-[5px] w-[5px] rounded-full ${isSel ? "bg-ink" : "bg-fg"}`} />}
              </span>
              <span className="flex flex-col gap-[3px]">
                {list.map((l) => {
                  const s = byId.get(l.student_id);
                  const leave = l.status === "leave";
                  const room = roomOf(l);
                  return (
                    <span
                      key={l.id}
                      className={`block min-w-0 rounded-[4px] border px-[3px] py-[2px] text-left leading-[14px] ${
                        isSel ? "border-ink/40" : "border-line"
                      }`}
                    >
                      <span className={`block truncate text-[12px] font-semibold ${leave ? "line-through" : ""}`}>{s?.name}</span>
                      <span className="block truncate text-[10.5px] md:text-[11.5px]">
                        <span className="md:hidden">{room?.slice(0, 1) ?? "？"}</span>
                        <span className="hidden md:inline">{room ?? "未分類"}</span>{" "}
                        <span className="num">{leave ? "假" : rateOf(l) || ""}</span>
                        {!l.slot_id && " 約"}
                      </span>
                    </span>
                  );
                })}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 點一天：當天每堂課可以請假、調課、取消；下面列出行事曆對不上的地方，再來是加一堂約課
function DayPanel({
  day,
  lessons,
  diff,
  locked,
  byId,
  roomOf,
  studentOf,
  onPatch,
  onDayOff,
  onUnpin,
  onMove,
  onDrop,
  onAdd,
  roster,
}: {
  day: string;
  lessons: Lesson[];
  diff: { onlyCal: CalendarEvent[]; onlyApp: Set<number>; calLeave: Set<number> } | undefined;
  locked: boolean;
  byId: Map<number, Student>;
  roomOf: (l: Lesson) => Classroom | null;
  studentOf: (title: string | null) => Student | null;
  onPatch: (l: Lesson, p: Partial<Lesson>) => void;
  onDayOff: (list: Lesson[], note: string) => void;
  onUnpin: (l: Lesson) => void;
  onMove: (l: Lesson, date: string, time: string) => Promise<void>;
  onDrop: (l: Lesson) => void;
  onAdd: (studentId: number, date: string, time: string) => Promise<boolean>;
  roster: Student[];
}) {
  const [moving, setMoving] = useState<number | null>(null);
  const live = lessons.filter((l) => l.status !== "cancelled").length;

  return (
    <>
      <h2 className="sec">
        <span>{dateLabel(day)}</span>
        <span className="meta">{locked ? "已保存" : live ? `${live} 堂` : ""}</span>
      </h2>
      {lessons.length === 0 ? (
        <p className="meta px-1">這天沒有課。</p>
      ) : (
        <div className="card py-1">
          <ul className="divide-y divide-line">
            {lessons.map((l) => {
              const s = byId.get(l.student_id);
              const leave = l.status === "leave";
              const cancelled = l.status === "cancelled";
              const notes = [
                roomOf(l) ?? "未分類",
                l.slot_id ? null : "約課",
                l.moved && l.slot_date && l.slot_date !== day ? `從 ${md(l.slot_date)} 調來` : null,
                cancelled ? "已取消，不算" : null,
                l.note && l.note !== "約課" ? l.note : null,
                l.pinned ? "手動" : null,
                diff?.onlyApp.has(l.id) ? "行事曆上沒有" : null,
                diff?.calLeave.has(l.id) ? "行事曆寫請假" : null,
              ].filter(Boolean);
              return (
                <li key={l.id} className="py-2">
                  <div className="flex items-center gap-3">
                    <span className="num w-12 shrink-0">{hhmm(l.start_at)}</span>
                    <span className="min-w-0 flex-1">
                      <span className={leave || cancelled ? "line-through" : ""}>{s?.name}</span>
                      <span className="meta block">{notes.join("・")}</span>
                    </span>
                  </div>
                  {!locked && (
                    <div className="mt-1 flex flex-wrap justify-end gap-2">
                      {l.pinned && l.slot_id && day >= taipeiDate(-7) && (
                        <button onClick={() => onUnpin(l)} className="btn-quiet text-[14px]">
                          照行事曆
                        </button>
                      )}
                      {cancelled ? (
                        <button onClick={() => onPatch(l, { status: "scheduled" })} className="btn-quiet text-[14px]">
                          恢復
                        </button>
                      ) : (
                        <>
                          <button
                            aria-pressed={leave}
                            onClick={() => onPatch(l, { status: leave ? "scheduled" : "leave" })}
                            aria-label={`${s?.name} ${leave ? "取消請假" : "請假"}`}
                            className="btn-quiet text-[14px]"
                          >
                            請假
                          </button>
                          <button
                            aria-expanded={moving === l.id}
                            onClick={() => setMoving(moving === l.id ? null : l.id)}
                            className="btn-quiet text-[14px]"
                          >
                            調課
                          </button>
                          <button
                            onClick={() => {
                              if (!l.slot_id) {
                                if (confirm(`刪掉 ${s?.name} 這堂約課？`)) onDrop(l);
                              } else onPatch(l, { status: "cancelled" });
                            }}
                            className="btn-quiet text-[14px]"
                          >
                            {l.slot_id ? "取消" : "刪除"}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  {moving === l.id && (
                    <MoveForm
                      lesson={l}
                      onCancel={() => setMoving(null)}
                      onMove={async (date, time) => {
                        await onMove(l, date, time);
                        setMoving(null);
                      }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {diff && diff.onlyCal.length > 0 && (
        <div className="card mt-2 py-1">
          <p className="meta pt-2">行事曆上有、App 沒有</p>
          <ul className="divide-y divide-line">
            {diff.onlyCal.map((e) => {
              const s = studentOf(e.title);
              return (
                <li key={e.id} className="flex items-center gap-3 py-1">
                  <span className="num w-12 shrink-0">{hhmm(e.start_at)}</span>
                  <span className="min-w-0 flex-1">{e.title}</span>
                  {!locked && s && !(e.title ?? "").includes("請假") && (
                    <button onClick={() => onAdd(s.id, day, hhmm(e.start_at))} className="btn-quiet my-1 text-[14px]">
                      加進 App
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {!locked && lessons.some((l) => l.status === "scheduled") && (
        <button
          onClick={() => {
            if (confirm(`${dateLabel(day)} 我請假？這天還照常的 ${lessons.filter((l) => l.status === "scheduled").length} 堂課會全部取消、不算錢。只取消部分的話，請一堂一堂按「取消」。`))
              onDayOff(lessons, "老師請假");
          }}
          className="btn-quiet mt-2 w-full"
        >
          我這天請假（整天的課取消）
        </button>
      )}
      {!locked && <AddLesson day={day} roster={roster} onAdd={onAdd} />}
    </>
  );
}

function MoveForm({ lesson, onMove, onCancel }: { lesson: Lesson; onMove: (date: string, time: string) => Promise<void>; onCancel: () => void }) {
  const [date, setDate] = useState(taipeiDateOf(lesson.start_at));
  const [time, setTime] = useState(hhmm(lesson.start_at));
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await onMove(date, time);
        setBusy(false);
      }}
      className="mt-2 flex flex-wrap items-center gap-2"
    >
      <span className="meta basis-full">改到哪天幾點？只改這一堂，之後照常。</span>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="新日期" className="field num w-auto min-w-0 flex-1" />
      <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="新時間" className="field num w-auto" />
      <div className="flex basis-full justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn-quiet">
          算了
        </button>
        <button disabled={busy || !date || !time} className="btn">
          調課
        </button>
      </div>
    </form>
  );
}

// 在選中的那天加一堂約課（單次加課、補課）
function AddLesson({
  day,
  roster,
  onAdd,
}: {
  day: string;
  roster: Student[];
  onAdd: (studentId: number, date: string, time: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [studentId, setStudentId] = useState("");
  const [time, setTime] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="btn-quiet mt-2 w-full">
        ＋ 這天加一堂約課（單次加課、補課）
      </button>
    );

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!studentId || !time) return;
        setBusy(true);
        if (await onAdd(Number(studentId), day, time)) {
          setStudentId("");
          setTime("");
          setOpen(false);
        }
        setBusy(false);
      }}
      className="card mt-2 flex flex-col gap-2"
    >
      <p className="meta">{dateLabel(day)} 加一堂。固定每週、隔週上的課請到學生清單加時段。</p>
      <div className="flex gap-2">
        <select value={studentId} onChange={(e) => setStudentId(e.target.value)} aria-label="學生" className="field min-w-0 flex-1">
          <option value="">選學生</option>
          {roster.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}（{s.classroom}）
            </option>
          ))}
        </select>
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="時間" className="field num w-auto" />
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className="btn-quiet">
          算了
        </button>
        <button disabled={busy || !studentId || !time} className="btn">
          加課
        </button>
      </div>
    </form>
  );
}

// 行事曆上出現沒看過的名字：問是哪間教室、不是學生、還是某位學生的另一種寫法
function NewNames({
  unsorted,
  roster,
  onClassroom,
  onIgnore,
  onMerge,
}: {
  unsorted: Student[];
  roster: Student[];
  onClassroom: (s: Student, c: Classroom) => void;
  onIgnore: (s: Student) => void;
  onMerge: (from: Student, to: Student) => void;
}) {
  return (
    <>
      <h2 className="sec">
        <span>New names</span>
        <span className="meta">行事曆上的新名字</span>
      </h2>
      <div className="card py-1">
        <ul className="divide-y divide-line">
          {unsorted.map((s) => (
            <li key={s.id} className="py-3">
              <p>
                「<span className="font-semibold">{s.name}</span>」是哪間教室的學生？選好才會算錢。
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {CLASSROOMS.map((c) => (
                  <button key={c} onClick={() => onClassroom(s, c)} className="btn-quiet">
                    {c}
                  </button>
                ))}
                <button onClick={() => onIgnore(s)} className="btn-quiet">
                  不是學生
                </button>
                <select
                  aria-label={`「${s.name}」其實是哪位學生`}
                  value=""
                  onChange={(e) => {
                    const to = roster.find((r) => r.id === Number(e.target.value));
                    if (to) onMerge(s, to);
                  }}
                  className="field basis-full"
                >
                  <option value="">其實是…（同一位學生的另一種寫法）</option>
                  {roster.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

type Freq = "1" | "2" | "once";

function Roster({
  students,
  slots,
  stats,
  today,
  onUpdate,
  onDelete,
  onAddSlot,
  onEndSlot,
  onAdd,
}: {
  students: Student[];
  slots: StudentSlot[];
  stats: Map<number, { total: number; leave: number }>;
  today: string;
  onUpdate: (id: number, patch: Partial<Student>) => void;
  onDelete: (s: Student) => void;
  onAddSlot: (studentId: number, date: string, time: string, every: 1 | 2, replace: boolean) => Promise<boolean>;
  onEndSlot: (sl: StudentSlot) => void;
  onAdd: (name: string, classroom: Classroom, first: { date: string; time: string; every: 1 | 2 } | null) => Promise<boolean>;
}) {
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [classroom, setClassroom] = useState<Classroom>("序曲");
  const [freq, setFreq] = useState<Freq>("1");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [busy, setBusy] = useState(false);
  const list = students.filter((s) => showInactive || s.active);
  const inactive = students.filter((s) => !s.active).length;
  // 還在用的時段（沒有結束日，或結束日在今天以後）
  const openSlots = (id: number) => slots.filter((sl) => sl.student_id === id && (!sl.end_date || sl.end_date >= today));
  const ready = name.trim() && (freq === "once" || (date && time));

  return (
    <>
      <h2 id="students" className="sec scroll-mt-6">
        <span>Students</span>
        <span className="meta">上課時段與請假率</span>
      </h2>
      {CLASSROOMS.map((c) => {
        const group = list.filter((s) => s.classroom === c);
        if (!group.length) return null;
        return (
          <div key={c} className="card mb-2 py-1">
            <p className="meta pt-2">
              {c}・{group.filter((s) => s.active).length} 位
            </p>
            <ul className="divide-y divide-line">
              {group.map((s) => {
                const st = stats.get(s.id) ?? { total: 0, leave: 0 };
                const open = editing === s.id;
                const mine = openSlots(s.id);
                return (
                  <li key={s.id}>
                    <button
                      onClick={() => setEditing(open ? null : s.id)}
                      aria-expanded={open}
                      className="flex min-h-11 w-full items-center gap-3 py-2 text-left"
                    >
                      <span className="min-w-0 flex-1">
                        <span className={s.active ? "" : "line-through"}>{s.name}</span>
                        <span className="meta block">
                          {!s.active ? "停課" : mine.length ? mine.map(slotLabel).join("、") : "約課"}
                        </span>
                      </span>
                      <span className="meta text-right">
                        共 {st.total} 堂
                        <br />
                        請假 {st.leave}
                      </span>
                      <span className="num w-11 text-right">{pct(st.leave, st.total)}</span>
                    </button>
                    {open && (
                      <StudentEditor
                        student={s}
                        slots={mine}
                        onUpdate={(patch) => onUpdate(s.id, patch)}
                        onDelete={() => onDelete(s)}
                        onAddSlot={(d, t, e, r) => onAddSlot(s.id, d, t, e, r)}
                        onEndSlot={onEndSlot}
                        onClose={() => setEditing(null)}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {inactive > 0 && (
        <button onClick={() => setShowInactive(!showInactive)} className="meta min-h-11">
          {showInactive ? "隱藏停課學生" : `顯示停課學生（${inactive}）`}
        </button>
      )}

      <h3 className="mt-4 font-semibold">新增學生</h3>
      <p className="meta mt-1">填第一堂課的日期和時間，之後每週（或隔週）同一天同一時間會自動排上。約課的學生不用填，在月曆點日期加課。</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready) return;
          setBusy(true);
          const ok = await onAdd(name.trim(), classroom, freq === "once" ? null : { date, time, every: Number(freq) as 1 | 2 });
          if (ok) {
            setName("");
            setDate("");
            setTime("");
          }
          setBusy(false);
        }}
        className="card mt-2 flex flex-col gap-2"
      >
        <div className="flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="名字" aria-label="名字" className="field min-w-0 flex-1" />
          <select value={classroom} onChange={(e) => setClassroom(e.target.value as Classroom)} aria-label="教室" className="field w-auto">
            {CLASSROOMS.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <FreqButtons value={freq} onChange={setFreq} />
        {freq !== "once" && (
          <div className="flex gap-2">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="第一堂日期" className="field num min-w-0 flex-1" />
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="時間" className="field num w-auto" />
          </div>
        )}
        <div className="flex justify-end">
          <button disabled={busy || !ready} className="btn">
            新增
          </button>
        </div>
      </form>
    </>
  );
}

function FreqButtons({ value, onChange, allowOnce = true }: { value: Freq; onChange: (f: Freq) => void; allowOnce?: boolean }) {
  const options: [Freq, string][] = [
    ["1", "每週"],
    ["2", "隔週"],
    ...(allowOnce ? ([["once", "約課"]] as [Freq, string][]) : []),
  ];
  return (
    <div className="flex gap-2" role="group" aria-label="多久上一次">
      {options.map(([v, label]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className="btn-quiet">
          {label}
        </button>
      ))}
    </div>
  );
}

function StudentEditor({
  student,
  slots,
  onUpdate,
  onDelete,
  onAddSlot,
  onEndSlot,
  onClose,
}: {
  student: Student;
  slots: StudentSlot[];
  onUpdate: (p: Partial<Student>) => void;
  onDelete: () => void;
  onAddSlot: (date: string, time: string, every: 1 | 2, replace: boolean) => Promise<boolean>;
  onEndSlot: (sl: StudentSlot) => void;
  onClose: () => void;
}) {
  const [aliases, setAliases] = useState(student.aliases.join("、"));
  const [adding, setAdding] = useState(false);
  const [freq, setFreq] = useState<Freq>("1");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [replace, setReplace] = useState(true);
  const [busy, setBusy] = useState(false);

  return (
    <div className="flex flex-col gap-2 pb-3">
      <div className="flex gap-2">
        {CLASSROOMS.map((c) => (
          <button key={c} aria-pressed={student.classroom === c} onClick={() => onUpdate({ classroom: c })} className="btn-quiet">
            {c}
          </button>
        ))}
        <button aria-pressed={!student.active} onClick={() => onUpdate({ active: !student.active })} className="btn-quiet">
          {student.active ? "停課" : "復課"}
        </button>
      </div>

      <p className="meta mt-1">上課時段</p>
      {slots.length === 0 && <p className="meta">沒有固定時段（約課）。</p>}
      {slots.map((sl) => (
        <div key={sl.id} className="flex items-center gap-2">
          <span className="min-w-0 flex-1">
            {slotLabel(sl)}
            <span className="meta ml-2">
              {md(sl.start_date)} 起{sl.end_date ? `，到 ${md(sl.end_date)}` : ""}
            </span>
          </span>
          {!sl.end_date && (
            <button
              onClick={() => {
                if (confirm(`${student.name} ${slotLabel(sl)} 從今天起不上了？之後排好的課會拿掉。`)) onEndSlot(sl);
              }}
              className="btn-quiet text-[14px]"
            >
              不上了
            </button>
          )}
        </div>
      ))}
      {!adding ? (
        <button onClick={() => setAdding(true)} className="btn-quiet">
          {slots.length ? "＋ 換時段或加一個時段" : "＋ 加固定時段"}
        </button>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!date || !time) return;
            setBusy(true);
            if (await onAddSlot(date, time, Number(freq) as 1 | 2, slots.length > 0 && replace)) {
              setAdding(false);
              setDate("");
              setTime("");
            }
            setBusy(false);
          }}
          className="flex flex-col gap-2 rounded-[6px] border border-line p-2"
        >
          <FreqButtons value={freq} onChange={setFreq} allowOnce={false} />
          <div className="flex gap-2">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="從哪天開始" className="field num min-w-0 flex-1" />
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="時間" className="field num w-auto" />
          </div>
          <p className="meta">日期填新時段的第一堂；隔週就從那天起每兩週一次。</p>
          {slots.length > 0 && (
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="h-5 w-5" />
              <span>取代原本的時段（舊時段上到前一天）</span>
            </label>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdding(false)} className="btn-quiet">
              算了
            </button>
            <button disabled={busy || !date || !time} className="btn">
              儲存時段
            </button>
          </div>
        </form>
      )}

      <label className="meta mt-1" htmlFor={`alias-${student.id}`}>
        行事曆上的其他寫法（對照用，用「、」分開）
      </label>
      <input
        id={`alias-${student.id}`}
        value={aliases}
        onChange={(e) => setAliases(e.target.value)}
        onBlur={() =>
          onUpdate({
            aliases: aliases
              .split(/[、,，]/)
              .map((a) => a.trim())
              .filter(Boolean),
          })
        }
        placeholder="例如：惠琪"
        className="field"
      />
      <div className="flex justify-between">
        <button
          onClick={() => {
            if (confirm(`刪除「${student.name}」？他的時段和上課紀錄會一起刪掉（已保存的月份刪不掉）。只是不上了請按「停課」。`)) onDelete();
          }}
          className="meta min-h-11"
        >
          刪除學生
        </button>
        <button onClick={onClose} className="meta min-h-11">
          收起
        </button>
      </div>
    </div>
  );
}

function Rates({ rates, onSave }: { rates: TeachRate[]; onSave: (c: Classroom, rate: number | null) => void }) {
  return (
    <>
      <h2 className="sec">
        <span>Rates</span>
        <span className="meta">一堂的鐘點費（已保存的月份不受影響）</span>
      </h2>
      <div className="card grid grid-cols-2 gap-3">
        {CLASSROOMS.map((c) => {
          const rate = rates.find((r) => r.classroom === c)?.rate;
          return (
            <label key={`${c}-${rate ?? ""}`} className="flex flex-col gap-1">
              <span className="meta">{c}</span>
              <input
                type="number"
                inputMode="numeric"
                defaultValue={rate ?? ""}
                placeholder="元"
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  const next = v === "" ? null : Math.max(0, Math.round(Number(v)));
                  if (next !== (rate ?? null)) onSave(c, next);
                }}
                className="field num"
              />
            </label>
          );
        })}
      </div>
    </>
  );
}
