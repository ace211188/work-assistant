"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { supabase } from "@/lib/supabase";
import { dateLabel, hhmm, taipeiDate, taipeiDateOf } from "@/lib/time";
import type { Classroom, Lesson, Student, TeachRate } from "@/lib/types";
import Masthead from "./Masthead";

const CLASSROOMS: Classroom[] = ["序曲", "領域"];
const MONTH_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEK_HEAD = ["日", "一", "二", "三", "四", "五", "六"];

const money = (n: number) => `NT$ ${n.toLocaleString("en-US")}`;
const pct = (leave: number, total: number) => (total ? `${Math.round((leave / total) * 100)}%` : "—");

function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

// 教課：課從 Apple「教課」行事曆自動進來。
// 一頁看完：薪水與請假率 → 月曆（點一天標請假）→ 學生清單與每位的請假率 → 新增學生 → 鐘點費
export default function Lessons() {
  const [month, setMonth] = useState(() => taipeiDate().slice(0, 7));
  const [selected, setSelected] = useState<string | null>(null);
  const year = month.slice(0, 4);
  const [students, setStudents] = useState<Student[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [gone, setGone] = useState<Lesson[]>([]);
  const [rates, setRates] = useState<TeachRate[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(0); // 「已經上過」的分界，每次載入時更新

  const reload = useCallback(async () => {
    const [s, l, g, r] = await Promise.all([
      supabase.from("pa_students").select("*").order("name"),
      supabase
        .from("pa_lessons")
        .select("*")
        .gte("start_at", `${year}-01-01T00:00:00+08:00`)
        .lte("start_at", `${year}-12-31T23:59:59+08:00`)
        .order("start_at"),
      supabase.from("pa_lessons").select("*").eq("status", "gone").order("start_at"),
      supabase.from("pa_teach_rates").select("*"),
    ]);
    setStudents((s.data as Student[]) ?? []);
    setLessons((l.data as Lesson[]) ?? []);
    setGone((g.data as Lesson[]) ?? []);
    setRates((r.data as TeachRate[]) ?? []);
    setNow(Date.now());
    setLoaded(true);
  }, [year]);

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

  async function setStatus(l: Lesson, status: Lesson["status"]) {
    setLessons((prev) => prev.map((x) => (x.id === l.id ? { ...x, status } : x)));
    setGone((prev) => prev.filter((x) => x.id !== l.id));
    const { error } = await supabase.from("pa_lessons").update({ status, updated_at: new Date().toISOString() }).eq("id", l.id);
    if (error) reload();
  }
  async function dropLesson(l: Lesson) {
    setLessons((prev) => prev.filter((x) => x.id !== l.id));
    setGone((prev) => prev.filter((x) => x.id !== l.id));
    const { error } = await supabase.from("pa_lessons").delete().eq("id", l.id);
    if (error) reload();
  }
  async function updateStudent(id: number, patch: Partial<Student>) {
    setStudents((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    const { error } = await supabase.from("pa_students").update(patch).eq("id", id);
    if (patch.kind === "ignore") {
      await supabase.from("pa_lessons").delete().eq("student_id", id);
      setLessons((prev) => prev.filter((l) => l.student_id !== id));
      setGone((prev) => prev.filter((l) => l.student_id !== id));
    }
    if (error) reload();
  }
  // 行事曆上的另一個寫法：課搬到正確的學生、記成別名，刪掉多出來的那筆
  async function mergeInto(from: Student, to: Student) {
    await supabase.from("pa_lessons").update({ student_id: to.id }).eq("student_id", from.id);
    await supabase.from("pa_students").update({ aliases: [...new Set([...to.aliases, from.name])] }).eq("id", to.id);
    await supabase.from("pa_students").delete().eq("id", from.id);
    reload();
  }
  // 約課、單次加課：沒有排進行事曆的課直接在 App 加（external_id 留空，行事曆同步不會動它）
  async function addLesson(studentId: number, date: string, time: string) {
    const { error } = await supabase
      .from("pa_lessons")
      .insert({ student_id: studentId, start_at: `${date}T${time}:00+08:00`, status: "scheduled", note: "加課" });
    if (!error) reload();
    return !error;
  }
  async function addStudent(name: string, classroom: Classroom) {
    const { error } = await supabase.from("pa_students").insert({ name, classroom });
    if (!error) reload();
    return !error;
  }
  async function saveRate(classroom: Classroom, rate: number | null) {
    setRates((prev) => [...prev.filter((r) => r.classroom !== classroom), { classroom, rate }]);
    const { error } = await supabase.from("pa_teach_rates").upsert({ classroom, rate }, { onConflict: "user_id,classroom" });
    if (error) reload();
  }

  // ---- 統計 ----
  const past = (l: Lesson) => new Date(l.start_at).getTime() <= now;
  const monthLessons = lessons.filter((l) => l.status !== "gone" && taipeiDateOf(l.start_at).startsWith(month));
  const counted = monthLessons.filter((l) => l.status === "scheduled");
  const taught = counted.filter(past);
  const monthLeave = monthLessons.filter((l) => l.status === "leave").length;
  const sum = (list: Lesson[]) => list.reduce((n, l) => n + (rateOf(l.student_id) ?? 0), 0);
  const missingRate = counted.some((l) => rateOf(l.student_id) === null);

  // 請假率＝請假堂數 ÷（已經過去的課＋請假），還沒上的課不算進分母
  const happened = lessons.filter((l) => l.status === "leave" || (l.status === "scheduled" && past(l)));
  const yearLeave = happened.filter((l) => l.status === "leave").length;
  const perStudent = new Map<number, { total: number; leave: number }>();
  for (const l of happened) {
    const s = perStudent.get(l.student_id) ?? { total: 0, leave: 0 };
    s.total += 1;
    if (l.status === "leave") s.leave += 1;
    perStudent.set(l.student_id, s);
  }

  const unsorted = students.filter((s) => s.kind === "student" && !s.classroom);
  const roster = students.filter((s) => s.kind === "student" && s.classroom);
  const byDate = new Map<string, Lesson[]>();
  for (const l of monthLessons) {
    const d = taipeiDateOf(l.start_at);
    byDate.set(d, [...(byDate.get(d) ?? []), l]);
  }
  const [y, m] = month.split("-").map(Number);
  const today = taipeiDate();
  const day = selected?.startsWith(month) ? selected : today.startsWith(month) ? today : null;
  const dayLessons = day ? byDate.get(day) ?? [] : [];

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

      <div>
            <div className="card mt-6">
              <p className="meta">本月預估薪水</p>
              <p className="num mt-1 font-[family-name:var(--font-garamond)] text-[34px] leading-none">
                {rates.every((r) => r.rate === null) ? "—" : money(sum(counted))}
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
                <div>
                  <p className="meta">本月請假率</p>
                  <p className="num text-[20px]">{pct(monthLeave, monthLeave + taught.length)}</p>
                </div>
                <div>
                  <p className="meta">{year} 年總請假率</p>
                  <p className="num text-[20px]">{pct(yearLeave, happened.length)}</p>
                </div>
              </div>
            </div>
            <p className="meta mt-2 px-1">
              已上 {taught.length} 堂（{money(sum(taught))}）・還有 {counted.length - taught.length} 堂・請假 {monthLeave} 堂
            </p>
            {missingRate && <p className="meta mt-1 px-1">有新名字還沒選教室，那幾堂先不算錢。</p>}

            {(gone.length > 0 || unsorted.length > 0) && (
              <Confirm
                gone={gone}
                unsorted={unsorted}
                roster={roster}
                byId={byId}
                onClassroom={(s, c) => updateStudent(s.id, { classroom: c })}
                onIgnore={(s) => updateStudent(s.id, { kind: "ignore" })}
                onMerge={mergeInto}
                onLeave={(l) => setStatus(l, "leave")}
                onDrop={dropLesson}
              />
            )}

            <MonthGrid
              month={month}
              today={today}
              selected={day}
              byDate={byDate}
              byId={byId}
              rateOf={rateOf}
              onSelect={setSelected}
              onMonth={(delta) => {
                setMonth(shiftMonth(month, delta));
                setSelected(null);
              }}
            />
            {loaded && byDate.size === 0 && <p className="meta mt-3 px-1">這個月還沒有課。課會從 Apple「教課」行事曆自動進來（每 30 分鐘一次）。</p>}

            {day && (
              <>
                <h2 className="sec">
                  <span>{dateLabel(day)}</span>
                  <span className="meta">{dayLessons.length ? `${dayLessons.length} 堂・點「請假」就不算錢` : ""}</span>
                </h2>
                {dayLessons.length === 0 ? (
                  <p className="meta px-1">這天沒有課。</p>
                ) : (
                  <div className="card py-1">
                    <ul className="divide-y divide-line">
                      {dayLessons.map((l) => {
                        const s = byId.get(l.student_id);
                        const leave = l.status === "leave";
                        return (
                          <li key={l.id} className="flex items-center gap-3 py-1">
                            <span className="num w-12 shrink-0">{hhmm(l.start_at)}</span>
                            <span className={`min-w-0 flex-1 ${leave ? "line-through" : ""}`}>
                              {s?.name}
                              <span className="meta ml-2">
                                {s?.classroom ?? "未分類"}
                                {l.external_id ? "" : "・加課"}
                              </span>
                            </span>
                            {!l.external_id && (
                              <button
                                onClick={() => {
                                  if (confirm(`刪掉 ${s?.name} ${dateLabel(day)} 這堂加課？`)) dropLesson(l);
                                }}
                                aria-label={`刪掉 ${s?.name} 這堂加課`}
                                className="meta min-h-11 px-1"
                              >
                                刪除
                              </button>
                            )}
                            <button
                              aria-pressed={leave}
                              onClick={() => setStatus(l, leave ? "scheduled" : "leave")}
                              aria-label={`${s?.name} ${dateLabel(day)} ${leave ? "取消請假" : "請假"}`}
                              className="btn-quiet my-1 text-[14px]"
                            >
                              請假
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
                <AddLesson key={day} day={day} roster={roster.filter((s) => s.active)} onAdd={addLesson} />
              </>
            )}
            <Roster students={roster} stats={perStudent} onUpdate={updateStudent} onAdd={addStudent} />
            <Rates rates={rates} onSave={saveRate} />
      </div>
    </div>
  );
}

// 月曆：每格列出當天每一堂課，點一格看當天的課、標請假
function MonthGrid({
  month,
  today,
  selected,
  byDate,
  byId,
  rateOf,
  onSelect,
  onMonth,
}: {
  month: string;
  today: string;
  selected: string | null;
  byDate: Map<string, Lesson[]>;
  byId: Map<number, Student>;
  rateOf: (studentId: number) => number | null;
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
        <button onClick={() => onMonth(-1)} aria-label="上個月" className="flex h-11 w-11 items-center justify-center">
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
          const list = byDate.get(date) ?? [];
          const isSel = date === selected;
          const isToday = date === today;
          return (
            <button
              key={date}
              onClick={() => onSelect(date)}
              aria-pressed={isSel}
              aria-label={`${dateLabel(date)}：${list.length ? list.map((l) => byId.get(l.student_id)?.name).join("、") : "沒有課"}`}
              className={`flex min-h-[78px] min-w-0 flex-col items-stretch gap-[2px] rounded-[4px] px-[2px] pb-1 pt-1 md:min-h-[110px] md:px-1 transition-transform active:scale-95 ${
                isSel ? "bg-fg text-ink" : ""
              }`}
            >
              <span
                className={`num mx-auto mb-[2px] flex h-6 w-6 items-center justify-center rounded-full text-[14px] ${
                  isToday && !isSel ? "border border-fg" : ""
                }`}
              >
                {Number(date.slice(8))}
              </span>
              {/* 每堂一張小卡（照 Notion 月曆的樣子）：名字、教室、這堂多少錢；請假劃掉 */}
              <span className="flex flex-col gap-[3px]">
                {list.map((l) => {
                  const s = byId.get(l.student_id);
                  const leave = l.status === "leave";
                  const rate = rateOf(l.student_id);
                  return (
                    <span
                      key={l.id}
                      className={`block min-w-0 rounded-[4px] border px-[3px] py-[2px] text-left leading-[14px] ${
                        isSel ? "border-ink/40" : "border-line"
                      }`}
                    >
                      <span className={`block truncate text-[12px] font-semibold ${leave ? "line-through" : ""}`}>{s?.name}</span>
                      <span className="block truncate text-[10.5px] md:text-[11.5px]">
                        <span className="md:hidden">{s?.classroom?.slice(0, 1) ?? "？"}</span>
                        <span className="hidden md:inline">{s?.classroom ?? "未分類"}</span>{" "}
                        <span className="num">{leave ? "假" : rate ?? ""}</span>
                        {!l.external_id && " 加"}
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

// 在選中的那天加一堂課（約課、補課、單次加課）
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
        ＋ 這天加一堂課（約課、補課）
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
      <p className="meta">{dateLabel(day)} 加一堂課。有排進 Apple 行事曆的課會自動出現，不用在這裡加。</p>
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
          取消
        </button>
        <button disabled={busy || !studentId || !time} className="btn">
          加課
        </button>
      </div>
    </form>
  );
}

function Confirm({
  gone,
  unsorted,
  roster,
  byId,
  onClassroom,
  onIgnore,
  onMerge,
  onLeave,
  onDrop,
}: {
  gone: Lesson[];
  unsorted: Student[];
  roster: Student[];
  byId: Map<number, Student>;
  onClassroom: (s: Student, c: Classroom) => void;
  onIgnore: (s: Student) => void;
  onMerge: (from: Student, to: Student) => void;
  onLeave: (l: Lesson) => void;
  onDrop: (l: Lesson) => void;
}) {
  return (
    <>
      <h2 className="sec">
        <span>To confirm</span>
        <span className="num">{gone.length + unsorted.length}</span>
      </h2>
      <div className="card py-1">
        <ul className="divide-y divide-line">
          {unsorted.map((s) => (
            <li key={`s${s.id}`} className="py-3">
              <p>
                「<span className="font-semibold">{s.name}</span>」是哪間教室的學生？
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
                    const to = byId.get(Number(e.target.value));
                    if (to) onMerge(s, to);
                  }}
                  className="field basis-full"
                >
                  <option value="">其實是…（同一位學生的另一個寫法）</option>
                  {roster.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </li>
          ))}
          {gone.map((l) => (
            <li key={`l${l.id}`} className="py-3">
              <p>
                <span className="font-semibold">{byId.get(l.student_id)?.name}</span> {dateLabel(taipeiDateOf(l.start_at))}{" "}
                <span className="num">{hhmm(l.start_at)}</span> 的課從行事曆不見了
              </p>
              <div className="mt-2 flex gap-2">
                <button onClick={() => onLeave(l)} className="btn-quiet">
                  學生請假
                </button>
                <button onClick={() => onDrop(l)} className="btn-quiet">
                  調課或取消，不算
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

function Roster({
  students,
  stats,
  onUpdate,
  onAdd,
}: {
  students: Student[];
  stats: Map<number, { total: number; leave: number }>;
  onUpdate: (id: number, patch: Partial<Student>) => void;
  onAdd: (name: string, classroom: Classroom) => Promise<boolean>;
}) {
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [classroom, setClassroom] = useState<Classroom>("序曲");
  const list = students.filter((s) => showInactive || s.active);
  const inactive = students.filter((s) => !s.active).length;

  return (
    <>
      <h2 id="students" className="sec scroll-mt-6">
        <span>Students</span>
        <span className="meta">每位學生的請假率</span>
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
                return (
                  <li key={s.id}>
                    <button
                      onClick={() => setEditing(open ? null : s.id)}
                      aria-expanded={open}
                      className="flex min-h-11 w-full items-center gap-3 py-2 text-left"
                    >
                      <span className={`min-w-0 flex-1 ${s.active ? "" : "line-through"}`}>{s.name}</span>
                      <span className="meta">
                        共 {st.total} 堂・請假 {st.leave}
                      </span>
                      <span className="num w-11 text-right">{pct(st.leave, st.total)}</span>
                    </button>
                    {open && <StudentEditor student={s} onUpdate={(patch) => onUpdate(s.id, patch)} onClose={() => setEditing(null)} />}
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
      <p className="meta mt-1">Apple「教課」行事曆出現新名字會自動加進來；也可以在這裡先加，名字要和行事曆上寫的一樣。</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (name.trim() && (await onAdd(name.trim(), classroom))) setName("");
        }}
        className="mt-2 flex gap-2"
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="新增學生" className="field min-w-0 flex-1" />
        <select value={classroom} onChange={(e) => setClassroom(e.target.value as Classroom)} aria-label="教室" className="field w-auto">
          {CLASSROOMS.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <button disabled={!name.trim()} className="btn">
          新增
        </button>
      </form>
    </>
  );
}

function StudentEditor({ student, onUpdate, onClose }: { student: Student; onUpdate: (p: Partial<Student>) => void; onClose: () => void }) {
  const [aliases, setAliases] = useState(student.aliases.join("、"));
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
      <label className="meta" htmlFor={`alias-${student.id}`}>
        行事曆上的其他寫法（用「、」分開）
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
            if (confirm(`「${student.name}」不是學生？他的上課紀錄會一起刪掉。`)) onUpdate({ kind: "ignore" });
          }}
          className="meta min-h-11"
        >
          不是學生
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
        <span className="meta">一堂的鐘點費</span>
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
