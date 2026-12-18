// 資料表與早晚內容的型別。早晚內容（pa_briefs.content）的格式說明見 routines/README.md

export type Urgency = "high" | "medium" | "low";
export type TodoStatus = "open" | "done" | "dropped";

export type Todo = {
  id: number;
  title: string;
  notes: string | null;
  status: TodoStatus;
  category: string | null;
  urgency_ai: Urgency | null;
  urgency_override: Urgency | null;
  urgency_reason: string | null;
  due_date: string | null;
  planned_date: string | null;
  planned_start: string | null;
  planned_end: string | null;
  defer_count: number;
  recurrence_id: number | null;
  created_at: string;
  completed_at: string | null;
};

export type InboxItem = {
  id: number;
  text: string;
  created_at: string;
  processed_at: string | null;
};

export type Thought = {
  id: number;
  date: string;
  format: "question" | "article" | "direction" | "concept" | "story";
  topic: string | null;
  title: string;
  body: string;
  why_relevant: string | null;
  question: string | null;
  source_url: string | null;
  feedback: "useful" | "not_useful" | null;
  comment: string | null;
};

// 交給助理（員工）的事
export type AssignmentStatus = "queued" | "working" | "needs_input" | "done" | "cancelled";
export type Assignment = {
  id: number;
  title: string;
  detail: string | null;
  source: "app" | "inbox" | "feedback" | "duty";
  duty_id: number | null;
  status: AssignmentStatus;
  result_title: string | null;
  result: string | null;
  created_at: string;
  updated_at: string;
  done_at: string | null;
};
export type AssignmentMessage = { id: number; assignment_id: number; author: "me" | "assistant"; body: string; created_at: string };

// 助理的固定職掌
export type Duty = {
  id: number;
  title: string;
  instructions: string;
  freq: "daily" | "weekly" | "monthly";
  weekday: number | null;
  monthday: number | null;
  after_time: string;
  active: boolean;
  last_run_on: string | null;
};
export type StaffRule = { id: number; content: string; active: boolean; created_at: string };
export type WeeklyContent = { report?: string };

// 助理對你寫下的東西給的回饋（員工排程寫入）
export type Feedback = {
  id: number;
  source_type: "idea" | "thought_comment" | "reflection" | "discussion";
  source_id: number;
  source_text: string;
  kind: "reply" | "request" | "skip";
  body: string;
  document_title: string | null;
  document: string | null;
  question: string | null;
  action: string | null;
  action_todo_id: number | null;
  assignment_id: number | null;
  dismissed_at: string | null;
  created_at: string;
};

export type CalendarEvent = {
  id: number;
  source: "apple" | "google";
  calendar_name: string | null;
  title: string | null;
  start_at: string;
  end_at: string;
  all_day: boolean;
  involves_me: boolean;
  involves_me_override: boolean | null;
};

export type WorkHour = { id: number; weekday: number; start_time: string; end_time: string };

export type Exception = {
  id: number;
  date: string;
  start_time: string | null;
  end_time: string | null;
  kind: "rest" | "work";
  note: string | null;
};

export type Recurrence = {
  id: number;
  title: string;
  rule: string;
  category: string | null;
  active: boolean;
};

export type Slot = { start: string; end: string; kind: "work" | "rest" };

export type MorningContent = {
  greeting?: string;
  thought_id?: number;
  free_slots?: Slot[];
  top3?: { todo_id: number; slot?: string; reason?: string }[];
  stale?: { todo_id: number; message: string }[];
  ideas?: { inbox_id: number; text: string }[];
};

export type PlanItem = { todo_id: number; start?: string; end?: string; reason?: string };

export type LessonChange = { date: string; time: string; name: string; kind: string; note?: string };
export type EveningContent = {
  summary?: string;
  // 課表：晚上排程從 pa_lessons 讀出來的今天、接下來 7 天的變動、新名字、本月薪水
  lessons?: {
    today?: string;
    changes?: LessonChange[];
    new_names?: string[];
    month?: { taught: number; to_date: number; planned: number; estimate: number };
  };
  done_ids?: number[];
  undone_ids?: number[];
  stale?: { todo_id: number; message: string }[];
  tomorrow?: { date: string; plan: PlanItem[]; free_slots?: Slot[] };
  ask_private?: string;
  reflection_question?: string;
  user_note?: string;
};

// 中午 12:00：整理上午記下的事、重排下午
export type MiddayContent = {
  summary?: string;
  new_todo_ids?: number[];
  ideas?: { inbox_id: number; text: string }[];
  afternoon?: { plan: PlanItem[]; free_slots?: Slot[] };
};

export type Brief<C> = {
  id: number;
  date: string;
  kind: "morning" | "midday" | "evening" | "weekly";
  content: C;
  status: "draft" | "confirmed";
  created_at: string;
};

// 教課紀錄：學生固定時段＝本來該上的課；Apple「教課」行事曆自動判斷請假／調課／約課；每月 5 號保存上個月
export type Classroom = "序曲" | "領域";
export type Student = {
  id: number;
  name: string;
  aliases: string[];
  classroom: Classroom | null;
  kind: "student" | "ignore";
  active: boolean;
  note: string | null;
};
// 固定上課時段：每週或隔週（隔週以 start_date 那天為基準）
export type StudentSlot = {
  id: number;
  student_id: number;
  weekday: number;
  start_time: string;
  minutes: number;
  every_weeks: 1 | 2;
  start_date: string;
  end_date: string | null;
};
// scheduled 照常（過去的就算有上）、leave 學生請假（0 元）、cancelled 取消（不算）
export type LessonStatus = "scheduled" | "leave" | "cancelled";
export type Lesson = {
  id: number;
  student_id: number;
  start_at: string;
  end_at: string | null;
  status: LessonStatus;
  external_id: string | null;
  note: string | null;
  slot_id: number | null;
  slot_date: string | null;
  moved: boolean;
  pinned: boolean; // 在 App 手動改過：行事曆同步不再改它
  classroom: Classroom | null; // 保存月份時寫入
  rate: number | null; // 保存月份時寫入
};
export type LessonMonth = { month: string; locked_at: string; lessons: number; leaves: number; salary: number };
export type TeachRate = { classroom: Classroom; rate: number | null };
