// 本機開發專用的示範資料：網址加 ?demo 時用假資料取代 Supabase，方便截圖檢查畫面。
// 只在 next dev 啟用，正式網站不會用到。
import { taipeiDate } from "./time";

type Row = Record<string, unknown>;

function sampleData(): Record<string, Row[]> {
  const today = taipeiDate();
  const at = (hm: string) => `${today}T${hm}:00+08:00`;
  const now = new Date().toISOString();
  const todo = (id: number, title: string, extra: Row = {}): Row => ({
    id, title, notes: null, status: "open", category: "行政", urgency_ai: "medium", urgency_override: null,
    urgency_reason: null, due_date: null, planned_date: null, planned_start: null, planned_end: null,
    defer_count: 0, recurrence_id: null, created_at: now, completed_at: null, updated_at: now, ...extra,
  });
  return {
    pa_profile: [{ user_id: "demo" }],
    pa_todos: [
      todo(1, "印好適性測驗體驗券", { category: "招生", urgency_ai: "high", due_date: taipeiDate(3), urgency_reason: "週五截止，還要等印刷" }),
      todo(2, "回覆李媽媽試聽時間", { category: "學生家長" }),
      todo(3, "確認 12 月老師排班", { category: "老師", defer_count: 3 }),
      todo(4, "整理老師合約範本", { category: "行政", urgency_ai: "low" }),
      todo(5, "更新官網的暑期課程頁", { category: "招生", urgency_ai: "low" }),
      todo(6, "繳 11 月房租", { category: "財務", status: "done", completed_at: now }),
      todo(7, "訂購節拍器三台", { category: "教學", status: "done", completed_at: now }),
    ],
    pa_inbox: [{ id: 1, text: "下週找美君討論寒假營隊", created_at: now, processed_at: null }],
    pa_assignments: [
      {
        id: 1, title: "寒假班招生公告", detail: "幫我寫一封寒假班招生公告，強調小班制", source: "app", duty_id: null, status: "done",
        result_title: "寒假班招生公告（初版）", result: "【序曲音樂學院｜寒假小班開課】\n\n寒假到了，讓孩子用音樂過一個不一樣的假期……\n\n上課日期：【日期】\n費用：【費用】",
        created_at: now, updated_at: now, done_at: now,
      },
      {
        id: 2, title: "每週排課檢查｜11/9", detail: null, source: "duty", duty_id: 1, status: "needs_input",
        result_title: "本週排課檢查", result: "| 日期 | 時間 | 教室 | 問題 |\n|---|---|---|---|\n| 11/11（二）| 16:00 | 協奏曲 | 兩堂課重疊 |",
        created_at: now, updated_at: now, done_at: null,
      },
      { id: 3, title: "查三家附近音樂教室的寒假方案", detail: "查三家附近音樂教室的寒假方案", source: "app", duty_id: null, status: "queued", result_title: null, result: null, created_at: now, updated_at: now, done_at: null },
    ],
    pa_assignment_messages: [
      { id: 1, assignment_id: 1, author: "me", body: "幫我寫一封寒假班招生公告，強調小班制", created_at: now },
      { id: 2, assignment_id: 1, author: "assistant", body: "寫好了，日期和費用用【】標出來，你補上就能發。", created_at: now },
      { id: 3, assignment_id: 2, author: "assistant", body: "11/11 協奏曲 16:00 兩堂課重疊，是其中一堂要換教室嗎？", created_at: now },
    ],
    pa_duties: [
      { id: 1, title: "每週排課檢查", instructions: "讀 Google 教室行事曆未來 7 天……", freq: "weekly", weekday: 1, monthday: null, after_time: "08:00:00", active: true, last_run_on: today },
      { id: 2, title: "研究簡報", instructions: "挑一個他現在最在意的經營問題……", freq: "weekly", weekday: 3, monthday: null, after_time: "08:00:00", active: true, last_run_on: null },
    ],
    pa_staff_rules: [{ id: 1, content: "信件語氣要親切，不要太正式", active: true, created_at: now }],
    pa_feedback: [
      {
        id: 1, kind: "reply", source_type: "idea", source_id: 9, source_text: "寒假可以辦親子音樂營", created_at: now, dismissed_at: null, action_todo_id: null,
        body: "這和你上週記的「家長常問寒假有沒有課」是同一件事：需求已經在了。親子營還有一個好處，家長在現場看到孩子上課，續報率通常比較高。",
        question: "你想讓親子營帶來新生，還是讓現有學生的家長更投入？",
        action: "問三位家長寒假有沒有興趣參加親子營",
      },
      {
        id: 3, kind: "request", source_type: "thought_comment", source_id: 1, source_text: "要談課不會永遠都是我自己做，你能做一個初版 mail 給我嗎", created_at: now, dismissed_at: null, action_todo_id: null,
        body: "做好了：一封給未來接手談課同事的交接信初版，家長分成四類，每類寫了要問的問題和常見疑慮。價格和試聽流程我留了空格，要你補。",
        question: "最近三位來談課的家長，各會被歸進哪一類？", action: null,
        document_title: "談課交接信（初版）",
        document: "主旨：談課交接｜家長類型與對應方式（初版）\n\n大家好，\n\n之後談課會逐步交給大家，這封信整理了目前的做法……\n\n一、為孩子找興趣型\n- 他想完成的事：讓孩子快樂地接觸音樂\n- 第一次要問：孩子幾歲？之前學過嗎？\n……",
      },
      {
        id: 2, kind: "reply", source_type: "thought_comment", source_id: 1, source_text: "停掉週末試聽有點捨不得，但真的太累了", created_at: now, dismissed_at: null, action_todo_id: null,
        body: "捨不得通常代表它曾經有用。可以先看過去三個月週末試聽的報名率，如果明顯比平日低，停掉就不是損失，而是把力氣放回更有效的地方。",
        question: null,
        action: null,
      },
    ],
    pa_thoughts: [{
      id: 1, date: today, format: "question", topic: "經營與領導",
      title: "停止，比開始更難",
      body: "大部分的忙，是因為我們很少決定「不做什麼」。每多一個招生管道、一個客製化的例外，都在吃掉你思考下一步的時間。",
      why_relevant: "這週有 4 件待辦都和招生有關，但多半是在補洞。",
      question: "如果明年招生要翻倍，你現在最該「停止」做的一件事是什麼？",
      source_url: null, feedback: null, comment: null,
    }],
    pa_direction: [{ content: "今年讓序曲的招生不再靠我一個人。" }],
    pa_calendar_events: [
      { id: 1, source: "google", calendar_name: "協奏曲教室", title: "宇群・鋼琴個別課", start_at: at("14:00"), end_at: at("16:00"), all_day: false, involves_me: true, involves_me_override: null },
      { id: 2, source: "google", calendar_name: "賦格教室", title: "小提琴團體課", start_at: at("15:00"), end_at: at("16:30"), all_day: false, involves_me: false, involves_me_override: null },
      { id: 3, source: "google", calendar_name: "前奏曲教室", title: "兒童音感班", start_at: at("17:00"), end_at: at("18:00"), all_day: false, involves_me: false, involves_me_override: null },
    ],
    pa_briefs: [
      {
        id: 1, date: today, kind: "morning", status: "draft", created_at: now,
        content: {
          greeting: "今天下午有一堂你的課，上午和傍晚各有一段空檔。",
          thought_id: 1,
          free_slots: [{ start: "10:00", end: "12:00", kind: "work" }, { start: "16:30", end: "18:00", kind: "work" }],
          top3: [
            { todo_id: 1, slot: "10:00 – 11:00", reason: "週五截止，印刷要兩天，今天一定要送出。" },
            { todo_id: 2, slot: "11:00 – 11:20", reason: "家長昨天就在等回覆。" },
            { todo_id: 3, slot: "16:30 – 17:00", reason: "下週一前要公布。" },
          ],
          stale: [{ todo_id: 3, message: "「確認 12 月老師排班」已經延了 3 次，是卡在誰的時間還沒定嗎？" }],
          ideas: [{ inbox_id: 9, text: "寒假可以辦親子音樂營" }],
        },
      },
      {
        id: 3, date: today, kind: "midday", status: "draft", created_at: now,
        content: {
          summary: "上午回覆了李媽媽，體驗券還沒送印，下午先處理它。",
          ideas: [{ inbox_id: 10, text: "成果發表會可以請家長幫忙錄影" }],
          afternoon: {
            plan: [
              { todo_id: 1, start: "16:30", end: "17:30", reason: "早上沒做到，今天一定要送出。" },
              { todo_id: 3, start: "17:30", end: "18:00", reason: "下週一前要公布，先確認兩位老師的時間。" },
            ],
            free_slots: [{ start: "16:30", end: "18:00", kind: "work" }],
          },
        },
      },
      {
        id: 2, date: today, kind: "evening", status: "draft", created_at: now,
        content: {
          summary: "今天完成了兩件事，房租也繳了。體驗券還沒送印，明天上午先處理。",
          lessons: {
            today: "今天上了 5 堂；仲寬請假，熙恩調到週三 13:00。",
            changes: [
              { date: "12-23", time: "13:00", name: "熙恩", kind: "調課", note: "從 12/20 調來" },
              { date: "12-25", time: "16:00", name: "珮瑜", kind: "取消", note: "老師請假" },
            ],
            new_names: ["胤伯"],
            month: { taught: 36, to_date: 19100, planned: 65, estimate: 34210 },
          },
          undone_ids: [1, 3],
          tomorrow: { date: taipeiDate(1), plan: [{ todo_id: 1, start: "10:00", end: "11:00", reason: "早上精神最好，先處理最急的。" }, { todo_id: 3, start: "11:30", end: "12:00" }] },
          reflection_question: "今天哪個瞬間，讓你覺得做這行是值得的？",
        },
      },
    ],
    ...lessonSample(today),
    pa_work_hours: [
      { id: 1, weekday: 2, start_time: "10:00", end_time: "21:00" }, { id: 2, weekday: 3, start_time: "10:00", end_time: "21:00" },
      { id: 3, weekday: 4, start_time: "13:00", end_time: "21:00" }, { id: 4, weekday: 6, start_time: "09:00", end_time: "18:00" },
    ],
    pa_exceptions: [{ id: 1, date: taipeiDate(2), start_time: null, end_time: null, kind: "rest", note: "家庭日" }],
    pa_recurrences: [{ id: 1, title: "繳房租", rule: "FREQ=MONTHLY;BYMONTHDAY=5", category: "財務", active: true }],
  };
}

// 教課示範資料：每位學生一個固定時段（哲瑋隔週）、惠琦是約課；上個月已保存；行事曆和 App 有兩處不一樣
function lessonSample(today: string): Record<string, Row[]> {
  const roster: [string, string, number, string, 1 | 2][] = [
    ["Teddy", "序曲", 2, "16:30", 1], ["熙恩", "序曲", 0, "11:00", 1], ["仲寬", "序曲", 0, "10:00", 1], ["品言", "序曲", 6, "11:30", 1],
    ["晅毅", "序曲", 6, "17:00", 1], ["尚謙", "序曲", 3, "14:00", 1], ["紫瑄", "領域", 5, "17:00", 1], ["哲瑋", "領域", 1, "20:00", 2],
    ["一誠", "領域", 3, "20:00", 1], ["惠琦", "領域", -1, "", 1],
  ];
  const students = roster.map(([name, classroom], i) => ({
    id: i + 1, name, aliases: name === "惠琦" ? ["惠琪"] : name === "一誠" ? ["ㄧ誠"] : [], classroom, kind: "student", active: true, note: null,
  }));
  const shift = (ym: string, n: number) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
  const thisMonth = today.slice(0, 7);
  const prevMonth = shift(thisMonth, -1);
  const from = `${prevMonth}-01`;
  const slots = roster
    .map(([, , wd, time, every], i) => ({ id: i + 1, student_id: i + 1, weekday: wd, start_time: `${time}:00`, minutes: 60, every_weeks: every, start_date: from, end_date: null }))
    .filter((sl) => sl.weekday >= 0);
  const lessons: Row[] = [];
  const events: Row[] = [];
  let id = 1;
  for (const ym of [prevMonth, thisMonth, shift(thisMonth, 1)]) {
    const [y, m] = ym.split("-").map(Number);
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    for (let d = 1; d <= days; d++) {
      const date = `${ym}-${String(d).padStart(2, "0")}`;
      const wd = new Date(`${date}T12:00:00+08:00`).getDay();
      for (const sl of slots) {
        if (sl.weekday !== wd) continue;
        const weeks = Math.round((Date.parse(date) - Date.parse(sl.start_date)) / 604800000);
        if (Math.floor(weeks) % sl.every_weeks !== 0) continue;
        const start = `${date}T${sl.start_time.slice(0, 5)}:00+08:00`;
        const status = id % 13 === 5 ? "leave" : "scheduled";
        const locked = ym === prevMonth;
        const c = students[sl.student_id - 1].classroom;
        lessons.push({
          id: id++, student_id: sl.student_id, start_at: start, end_at: null, status, external_id: null, note: null,
          slot_id: sl.id, slot_date: date, moved: false, classroom: locked ? c : null, rate: locked ? (c === "序曲" ? 550 : 480) : null,
        });
        // 行事曆：最近兩週以後的課，名字用行事曆上的寫法；第 3 個星期三一誠那堂行事曆上沒有
        if (date >= taipeiDate(-13) && ym === thisMonth && !(sl.student_id === 9 && d > 14 && d <= 21)) {
          const name = students[sl.student_id - 1].aliases[0] ?? students[sl.student_id - 1].name;
          events.push({ id: 100 + id, source: "apple", calendar_name: "教課", title: status === "leave" ? `${name}請假` : name, start_at: start, end_at: start, all_day: false, involves_me: true, involves_me_override: null });
        }
      }
    }
  }
  // 惠琦約課：一堂在 App、一堂只在行事曆
  lessons.push({ id: id++, student_id: 10, start_at: `${thisMonth}-18T16:00:00+08:00`, end_at: null, status: "scheduled", external_id: null, note: "約課", slot_id: null, slot_date: null, moved: false, classroom: null, rate: null });
  students.push({ id: 11, name: "小魚", aliases: [], classroom: null as unknown as string, kind: "student", active: true, note: null });
  lessons.push({ id: id++, student_id: 11, start_at: `${thisMonth}-20T15:00:00+08:00`, end_at: null, status: "scheduled", external_id: "demo", note: "約課", slot_id: null, slot_date: null, moved: false, pinned: false, classroom: null, rate: null });
  events.push({ id: 999, source: "apple", calendar_name: "教課", title: "惠琪", start_at: `${thisMonth}-23T18:00:00+08:00`, end_at: `${thisMonth}-23T19:00:00+08:00`, all_day: false, involves_me: true, involves_me_override: null });
  const prev = lessons.filter((l) => String(l.slot_date ?? "").startsWith(prevMonth));
  return {
    pa_students: students,
    pa_student_slots: slots,
    pa_lessons: lessons,
    pa_lesson_months: [{
      month: from, locked_at: `${thisMonth}-05T00:00:00+08:00`,
      lessons: prev.filter((l) => l.status === "scheduled").length,
      leaves: prev.filter((l) => l.status === "leave").length,
      salary: prev.filter((l) => l.status === "scheduled").reduce((n, l) => n + Number(l.rate), 0),
    }],
    pa_teach_rates: [{ classroom: "序曲", rate: 550 }, { classroom: "領域", rate: 480 }],
    lesson_calendar: events,
  };
}

class Query implements PromiseLike<{ data: unknown; error: null }> {
  private filters: ((r: Row) => boolean)[] = [];
  private mode: "many" | "one" = "many";
  private max = Infinity;
  private write = false;
  constructor(private rows: Row[]) {}
  select() { return this; }
  order() { return this; }
  or() { return this; }
  limit(n: number) { this.max = n; return this; }
  eq(k: string, v: unknown) { this.filters.push((r) => r[k] === v); return this; }
  is(k: string, v: unknown) { this.filters.push((r) => (r[k] ?? null) === v); return this; }
  neq(k: string, v: unknown) { this.filters.push((r) => r[k] !== v); return this; }
  in(k: string, v: unknown[]) { this.filters.push((r) => v.includes(r[k])); return this; }
  gte(k: string, v: string) { this.filters.push((r) => String(r[k]) >= v); return this; }
  lte(k: string, v: string) { this.filters.push((r) => String(r[k]) <= v); return this; }
  lt(k: string, v: string) { this.filters.push((r) => String(r[k]) < v); return this; }
  maybeSingle() { this.mode = "one"; return this; }
  single() { this.mode = "one"; return this; }
  insert() { this.write = true; return this; }
  update() { this.write = true; return this; }
  upsert() { this.write = true; return this; }
  delete() { this.write = true; return this; }
  then<A, B>(ok?: ((v: { data: unknown; error: null }) => A | PromiseLike<A>) | null, fail?: ((e: unknown) => B | PromiseLike<B>) | null) {
    const rows = this.write ? [] : this.rows.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
    const data = this.mode === "one" ? rows[0] ?? null : rows;
    return Promise.resolve({ data, error: null as null }).then(ok, fail);
  }
}

export function createDemoClient() {
  const tables = sampleData();
  tables.pa_calendar_events = [...(tables.pa_calendar_events ?? []), ...(tables.lesson_calendar ?? [])];
  const session = { access_token: "demo", user: { id: "demo" } };
  return {
    from: (table: string) => new Query(tables[table] ?? []),
    rpc: async () => ({ data: 0, error: null }),
    auth: {
      getSession: async () => ({ data: { session } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signOut: async () => ({ error: null }),
      signInWithPassword: async () => ({ error: null }),
      signUp: async () => ({ data: { session }, error: null }),
    },
  };
}
