import { createClient } from "@supabase/supabase-js";
import { validateBackup } from "./backup.ts";
import { decodeStudyData, encodeStudyData } from "./studyData.ts";
import { allBasicEarned, badgeProgress, isCollectionBadge, decodeBadgeDetails, encodeBadgeDetails, getBadgeRewardPoints, nextKey, seriesAwards, validBadge } from "./badgeRules.ts";
export { getBadgeRewardPoints, getBadgeStats, type BadgeStats } from "./badgeRules.ts";
import type { AppSettings, BackupData, Badge, ExamRecord, PointLedger, Reward, Subject, Task } from "./types";

const SUPABASE_URL = "https://ufxmtxyziymozszkoajw.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVmeG10eHl6aXltb3pzemtvYWp3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzgyNTE5MDAsImV4cCI6MjA5MzgyNzkwMH0.-Z9FZwTH7xx87BFKciVPkFtJMtb5k_FWrq-ofAeADwo";

export const DEFAULT_FAMILY_CODE = "nickel-homework-2026";
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

type TaskRow = {
  id: string;
  family_code: string;
  category: string;
  assignment_type?: string | null;
  title: string;
  description?: string | null;
  planned_minutes?: number | null;
  actual_minutes?: number | null;
  start_time?: string | null;
  end_time?: string | null;
  status: Task["status"];
  repeat_type: Task["repeatType"];
  repeat_days?: number[] | null;
  start_date: string;
  end_date?: string | null;
  auto_complete: boolean;
  reward_points: number;
  penalty_points: number;
  overdue_points: number;
  created_at: string;
};

type ExamRow = {
  id: string;
  family_code: string;
  subject: string;
  exam_type?: string | null;
  grade?: string | null;
  semester?: string | null;
  exam_name: string;
  score: number;
  total_score: number;
  average_score?: number | null;
  class_rank?: number | null;
  grade_rank?: number | null;
  reward_points?: number | null;
  exam_date: string;
};

type BadgeRow = Pick<Badge, "id" | "name" | "icon" | "description" | "unlocked"> & {
  family_code: string; unlocked_at?: string | null; condition_type: string; condition_value: number;
};
type RewardRow = Pick<Reward, "id" | "title" | "enabled"> & {
  family_code: string; points_cost: number; icon?: string | null; description?: string | null;
};
type LedgerRow = {
  id: string;
  family_code: string;
  type: PointLedger["type"];
  points: number;
  reason: string;
  created_at: string;
};
type SettingsRow = { id: string; family_code: string; child_name: string; parent_password?: string | null; badge_start_date?: string | null };
type SubjectRow = { id: string; family_code: string; name: string; color: string; show_on_home: boolean; sort_order: number };
type TaskDeletionRow = { family_code: string; task_id: string; created_at: string };
type TaskDailyPlanRow = { family_code: string; task_id: string; plan_date: string; planned_minutes: number; created_at: string };
type TaskPatch = Partial<Omit<Task, "endDate" | "startTime" | "endTime" | "repeatDays">> & {
  endDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  repeatDays?: number[] | null;
};

const defaultSubjects: Array<Omit<SubjectRow, "family_code">> = [
  { id: "chinese", name: "语文", color: "#ef4444", show_on_home: true, sort_order: 1 },
  { id: "math", name: "数学", color: "#2563eb", show_on_home: true, sort_order: 2 },
  { id: "english", name: "英语", color: "#16a34a", show_on_home: true, sort_order: 3 },
  { id: "science", name: "科学", color: "#9333ea", show_on_home: true, sort_order: 4 },
  { id: "reading", name: "阅读", color: "#f59e0b", show_on_home: true, sort_order: 5 },
  { id: "other", name: "其他", color: "#0d9488", show_on_home: false, sort_order: 6 },
];

export async function fetchCloudData(familyCode: string): Promise<BackupData> {
  const [tasks, exams, badges, rewards, ledger, settings, subjects, taskDailyPlans] = await Promise.all([
    selectRows<TaskRow>("family_tasks", familyCode, "created_at", false),
    selectRows<ExamRow>("family_exams", familyCode, "exam_date", false),
    selectRows<BadgeRow>("family_badges", familyCode),
    selectRows<RewardRow>("family_rewards", familyCode),
    selectRows<LedgerRow>("family_ledger", familyCode, "created_at", false),
    selectRows<SettingsRow>("family_settings", familyCode),
    selectRows<SubjectRow>("family_subjects", familyCode, "sort_order"),
    selectRows<TaskDailyPlanRow>("family_task_daily_plans", familyCode, "plan_date"),
  ]);

  const dailyPlansByTask = new Map<string, Record<string, number>>();
  for (const plan of taskDailyPlans) {
    const taskPlans = dailyPlansByTask.get(plan.task_id) ?? {};
    taskPlans[plan.plan_date] = plan.planned_minutes;
    dailyPlansByTask.set(plan.task_id, taskPlans);
  }

  return {
    tasks: tasks.map((task) => fromTaskRow(task, dailyPlansByTask.get(task.id))),
    exams: exams.map(fromExamRow),
    badges: badges.map(fromBadgeRow),
    rewards: rewards.map(fromRewardRow),
    subjects: subjects.map(fromSubjectRow),
    ledger: ledger.map(fromLedgerRow),
    settings: settings.map(fromSettingsRow),
    exportedAt: new Date().toISOString(),
  };
}

export async function ensureCloudSeedData(familyCode: string, data: BackupData): Promise<boolean> {
  const writes: Promise<void>[] = [];
  const seed = (table: string, rows: object[]) => {
    writes.push(upsertRows(table, rows.map((row) => ({ ...row, family_code: familyCode })), true));
  };

  // An empty collection in an existing family can be a deliberate choice.
  const newFamily = !data.settings.length && !data.tasks?.length && !data.ledger?.length && !data.exams?.length;
  if (data.badges.length === 0 && newFamily) {
    seed(
      "family_badges",
      [
        {
          id: "first-task",
          name: "第一颗星",
          description: "完成第一个学习任务",
          icon: "Star",
          unlocked: false,
          condition_type: "completedTasks",
          condition_value: 1,
        },
        {
          id: "focus-60",
          name: "专注一小时",
          description: "累计学习 60 分钟",
          icon: "Clock",
          unlocked: false,
          condition_type: "studyMinutes",
          condition_value: 60,
        },
        {
          id: "active-3",
          name: "三日小探险家",
          description: "累计学习 3 天，记总时间也算",
          icon: "Trophy",
          unlocked: false,
          condition_type: "activeDays",
          condition_value: 3,
        },
      ],
    );
  }

  if (data.rewards.length === 0 && newFamily) {
    seed(
      "family_rewards",
      [
        { id: "cartoon", title: "看一集动画", points_cost: 20, icon: "Tv", enabled: true },
        { id: "snack", title: "选择一个零食", points_cost: 30, icon: "Cookie", enabled: true },
        { id: "zoo", title: "动物园计划", points_cost: 120, icon: "Ticket", enabled: true },
      ],
    );
  }

  if (data.settings.length === 0) {
    seed("family_settings", [{ id: "default", child_name: "小朋友", parent_password: "admin", badge_start_date: getLocalDateText() }]);
  }

  if (!data.subjects?.length) seed("family_subjects", defaultSubjects);
  await Promise.all(writes);
  return writes.length > 0;
}

export async function addCloudTask(familyCode: string, task: Task) {
  await upsertRows("family_tasks", [toTaskRow(familyCode, task)]);
}

export async function addCloudTasks(familyCode: string, tasks: Task[], ignoreDuplicates = false) {
  await upsertRows("family_tasks", tasks.map((task) => toTaskRow(familyCode, task)), ignoreDuplicates);
}

export async function upsertCloudTaskDailyPlans(familyCode: string, plans: Array<{ taskId: string; planDate: string; plannedMinutes: number }>) {
  await upsertRows(
    "family_task_daily_plans",
    plans.map((plan) => ({
      family_code: familyCode,
      task_id: plan.taskId,
      plan_date: plan.planDate,
      planned_minutes: plan.plannedMinutes,
      created_at: new Date().toISOString(),
    })),
  );
}

export async function deleteCloudTaskDailyPlans(familyCode: string, taskId: string) {
  const { error } = await supabase.from("family_task_daily_plans").delete().eq("family_code", familyCode).eq("task_id", taskId);
  if (error) throw error;
}

function editsStudyData(changes: TaskPatch) {
  return "description" in changes || "estimated" in changes || "segments" in changes || "totalSessionId" in changes;
}

export async function updateCloudTask(familyCode: string, id: string, changes: TaskPatch) {
  // Legacy callers without the original task must not clobber hidden timing fields.
  if (editsStudyData(changes)) {
    const { data, error } = await supabase.from("family_tasks").select("*").eq("family_code", familyCode).eq("id", id).single();
    if (error) throw error;
    if (!await updateCloudTaskIfUnchanged(familyCode, fromTaskRow(data), changes)) {
      throw new Error("作业已变动，请刷新后再试。");
    }
    return;
  }
  const { error } = await supabase.from("family_tasks").update(toTaskPatch(changes)).eq("family_code", familyCode).eq("id", id);
  if (error) throw error;
}

// The predicates and update run in one statement. Only the winning device should post points.
export async function updateCloudTaskIfUnchanged(familyCode: string, task: Task, changes: TaskPatch): Promise<boolean> {
  let query = supabase.from("family_tasks").update(toTaskPatch(changes, task))
    .eq("family_code", familyCode)
    .eq("id", task.id)
    .eq("status", task.status)
    .eq("start_date", task.startDate)
    .eq("repeat_type", task.repeatType)
    .eq("auto_complete", task.autoComplete)
    .eq("reward_points", task.rewardPoints)
    .eq("penalty_points", task.penaltyPoints)
    .eq("overdue_points", task.overduePoints);
  query = task.startTime ? query.eq("start_time", task.startTime) : query.or('start_time.is.null,start_time.eq.""');
  query = task.actualMinutes == null ? query.is("actual_minutes", null) : query.eq("actual_minutes", task.actualMinutes);
  query = task.endDate == null ? query.is("end_date", null) : query.eq("end_date", task.endDate);
  const description = encodeStudyData(task);
  query = description === undefined ? query.is("description", null) : query.eq("description", description);
  const { data, error } = await query.select("id");
  if (error) throw error;
  return data.length === 1;
}

export async function deleteCloudTask(familyCode: string, id: string) {
  const { error } = await supabase.from("family_tasks").delete().eq("family_code", familyCode).eq("id", id);
  if (error) throw error;
}

export async function addCloudTaskDeletion(familyCode: string, taskId: string) {
  await upsertRows("family_task_deletions", [{ family_code: familyCode, task_id: taskId, created_at: new Date().toISOString() }]);
}

export async function fetchCloudTaskDeletionIds(familyCode: string) {
  const rows = await selectRows<TaskDeletionRow>("family_task_deletions", familyCode, "created_at", false);
  return new Set(rows.map((row) => row.task_id));
}

export async function addCloudExam(familyCode: string, exam: ExamRecord) {
  await upsertRows("family_exams", [toExamRow(familyCode, exam)]);
}

export async function updateCloudExam(familyCode: string, exam: ExamRecord) {
  await upsertRows("family_exams", [toExamRow(familyCode, exam)]);
}

export async function deleteCloudExam(familyCode: string, id: string) {
  const { error } = await supabase.from("family_exams").delete().eq("family_code", familyCode).eq("id", id);
  if (error) throw error;
}

export async function upsertCloudSubject(familyCode: string, subject: Subject) {
  await upsertRows("family_subjects", [toSubjectRow(familyCode, subject)]);
}

export async function deleteCloudSubject(familyCode: string, id: string) {
  const { error } = await supabase.from("family_subjects").delete().eq("family_code", familyCode).eq("id", id);
  if (error) throw error;
}

export async function addCloudLedger(familyCode: string, type: PointLedger["type"], points: number, reason: string, id?: string) {
  await upsertRows("family_ledger", [
    {
      id: id ?? crypto.randomUUID(),
      family_code: familyCode,
      type,
      points,
      reason,
      created_at: new Date().toISOString(),
    },
  ], id !== undefined);
}

export async function deleteCloudLedger(familyCode: string, id: string) {
  const { error } = await supabase.from("family_ledger").delete().eq("family_code", familyCode).eq("id", id);
  if (error) throw error;
}

export async function upsertCloudReward(familyCode: string, reward: Reward) {
  await upsertRows("family_rewards", [toRewardRow(familyCode, reward)]);
}

export async function deleteCloudReward(familyCode: string, id: string) {
  const { error } = await supabase.from("family_rewards").delete().eq("family_code", familyCode).eq("id", id);
  if (error) throw error;
}

function checkRule(badge: Badge) {
  if (!badge.name.trim() || !validBadge(badge)) {
    throw new Error("请检查勋章名称、目标和积分。");
  }
}

export async function upsertCloudBadge(familyCode: string, badge: Badge) {
  checkRule(badge);
  if (badge.unlocked || badge.unlockedAt || badge.awardingAt || badge.lastAward) throw new Error("新勋章不能预先解锁。");
  await upsertRows("family_badges", [toBadgeRow(familyCode, badge)], true);
}

function badgeMatch(familyCode: string, badge: Badge) {
  return {
    family_code: familyCode, id: badge.id, unlocked: false,
    condition_type: badge.conditionType, condition_value: badge.conditionValue,
    name: badge.name, icon: badge.icon, description: encodeBadgeDetails(badge),
  };
}

export async function updateCloudBadgeIfUnchanged(familyCode: string, original: Badge, next: Badge): Promise<boolean> {
  if (original.id !== next.id || original.lastAward || next.lastAward || original.unlocked || original.unlockedAt || original.awardingAt
    || next.unlocked || next.unlockedAt || next.awardingAt) return false;
  checkRule(next);
  const { data, error } = await supabase.from("family_badges")
    .update({
      name: next.name, icon: next.icon, description: encodeBadgeDetails(next),
      condition_type: next.conditionType, condition_value: next.conditionValue,
    })
    .match(badgeMatch(familyCode, original)).is("unlocked_at", null).select("id");
  if (error) throw error;
  return data.length === 1;
}

export async function deleteCloudBadge(familyCode: string, id: string, original?: Badge): Promise<boolean> {
  if (!original) {
    const { data, error } = await supabase.from("family_badges").select("*").eq("family_code", familyCode).eq("id", id).maybeSingle();
    if (error) throw error;
    if (!data) return false;
    original = fromBadgeRow(data);
  }
  if (original.id !== id || original.lastAward || original.unlocked || original.unlockedAt || original.awardingAt) return false;
  const { data, error } = await supabase.from("family_badges").delete()
    .match(badgeMatch(familyCode, original)).is("unlocked_at", null).select("id");
  if (error) throw error;
  return data.length === 1;
}

export async function updateCloudSettings(familyCode: string, settings: AppSettings) {
  await upsertRows("family_settings", [{ id: settings.id, family_code: familyCode, child_name: settings.childName, parent_password: settings.parentPassword ?? "admin", badge_start_date: settings.badgeStartDate }]);
}

function badgeRewardId(familyCode: string, id: string) {
  return "badge-reward:" + familyCode + ":" + id;
}

export async function restoreCloudBackup(familyCode: string, input: BackupData, mode: "overwrite" | "merge") {
  // Check and materialize every row before issuing even the first destructive request.
  const backup = validateBackup(input);
  const tables: Record<string, object[]> = {
    family_tasks: backup.tasks.map((task) => toTaskRow(familyCode, task)),
    family_exams: backup.exams.map((exam) => toExamRow(familyCode, exam)),
    family_badges: backup.badges.map((badge) => toBadgeRow(familyCode, badge)),
    family_rewards: backup.rewards.map((reward) => toRewardRow(familyCode, reward)),
    family_task_daily_plans: backup.tasks.flatMap((task) =>
      Object.entries(task.dailyPlans ?? {}).map(([planDate, plannedMinutes]) => ({
        family_code: familyCode,
        task_id: task.id,
        plan_date: planDate,
        planned_minutes: plannedMinutes,
        created_at: new Date().toISOString(),
      })),
    ),
    family_settings: backup.settings.map((setting) => ({
      id: setting.id,
      family_code: familyCode,
      child_name: setting.childName,
      parent_password: setting.parentPassword ?? "admin",
      badge_start_date: setting.badgeStartDate,
    })),
  };
  // Missing collections in legacy backups are not instructions to clear those tables.
  if (backup.subjects) tables.family_subjects = backup.subjects.map((subject) => toSubjectRow(familyCode, subject));
  if (backup.ledger) {
    // The family code is part of a reward's unique key. Re-key a transferred
    // reward so resuming a partially issued badge cannot credit it twice.
    const targetIds = new Set<string>();
    tables.family_ledger = backup.ledger.map((row) => {
      const local = toLedgerRow(familyCode, row);
      if (row.id.startsWith("badge-reward:")) {
        const owner = backup.badges.find(badge => row.id.endsWith(":" + badge.id));
        if (owner) local.id = badgeRewardId(familyCode, owner.id);
      }
      if (targetIds.has(local.id)) throw new Error("备份中存在重复的勋章奖励，请检查积分流水。");
      targetIds.add(local.id);
      return local;
    });
  }
  if (mode === "overwrite") {
    await Promise.all([...Object.keys(tables), "family_task_deletions"].map((table) => deleteFamilyRows(table, familyCode)));
    // Restore exceptions only when replacing a series. A merge must not hide existing tasks.
    await upsertRows("family_task_deletions", (backup.deletedTaskIds ?? []).map((task_id) => ({
      family_code: familyCode, task_id, created_at: new Date().toISOString(),
    })));
  }
  await Promise.all(Object.entries(tables).map(([table, rows]) =>
    // Merging an older backup must not relock a badge or change an issued reward.
    upsertRows(table, rows, mode === "merge" && (table === "family_badges" || table === "family_ledger")),
  ));
}

export function getPointBalance(ledger: PointLedger[]) {
  return ledger.reduce((sum, row) => sum + row.points, 0);
}

// Claim the locked rule before posting points. A failed second/third request
// leaves a recoverable marker, not a re-awardable badge or an orphan payment.
async function settleBadge(familyCode: string, badge: Badge): Promise<boolean> {
  if (badge.unlocked || badge.unlockedAt) return false;
  checkRule(badge);
  const issuedAt = badge.awardingAt ?? new Date().toISOString();
  const points = getBadgeRewardPoints(badge);
  let expected = badge;
  if (points > 0) {
    const claim = { ...badge, awardingAt: issuedAt };
    // Recheck pending awards too: the user may have restored a different
    // snapshot since the failed request, or completed it on another device.
    const { data, error } = await supabase.from("family_badges")
      .update({ description: encodeBadgeDetails(claim) })
      .match(badgeMatch(familyCode, badge)).is("unlocked_at", null).select("id");
    if (error) throw error;
    if (!data.length) return false;
    await addCloudLedger(familyCode, "earn", points, "解锁成就：" + badge.name, badgeRewardId(familyCode, badge.id));
    expected = claim;
  }
  const { data, error } = await supabase.from("family_badges")
    .update({ unlocked: true, unlocked_at: issuedAt, description: encodeBadgeDetails({ ...badge, awardingAt: undefined }) })
    .match(badgeMatch(familyCode, expected)).is("unlocked_at", null).select("id");
  if (error) throw error;
  return data.length === 1;
}

// The exact award batch is claimed before any writes. On retry (even after
// midnight) use that claim, not the new date or a possibly changed score.
async function settleSeries(familyCode:string, rule:Badge, key:string) {
  const at = rule.awardingAt ?? new Date().toISOString();
  const claim = {...rule, awardingAt:at, pendingKey:key};
  checkRule(claim);
  if (!await changeSeries(familyCode,rule,claim)) return false;
  const awards = seriesAwards(rule,key,at);
  const payments = awards.filter(b=>b.rewardPoints).map(b=>({
    id:badgeRewardId(familyCode,b.id), family_code:familyCode, type:"earn", points:b.rewardPoints,
    reason:"解锁成就：" + b.name + (b.periodStart ? " · " + b.periodStart : ""), created_at:at,
  }));
  // Insert snapshots first, so even a partial backup knows the payment IDs.
  await upsertRows("family_badges",awards.map(b=>toBadgeRow(familyCode,b)),true);
  await upsertRows("family_ledger",payments,true);
  return changeSeries(familyCode,claim,{...rule,lastAward:key,pendingKey:undefined,awardingAt:undefined});
}

async function changeSeries(familyCode:string, badge:Badge, next:Badge) {
  const {data,error} = await supabase.from("family_badges")
    .update({description:encodeBadgeDetails(next)})
    .match(badgeMatch(familyCode,badge)).is("unlocked_at",null).select("id");
  if (error) throw error;
  return data.length === 1;
}

export async function pauseCloudBadge(familyCode:string, badge:Badge, paused:boolean) {
  if ((!badge.levels && !badge.period) || badge.unlocked || badge.awardingAt) return false;
  return changeSeries(familyCode,badge,{...badge,paused:paused || undefined});
}

export async function showcaseCloudBadge(familyCode:string, badge:Badge, show:boolean) {
  if (!badge.unlocked || badge.awardingAt) return false;
  const {data,error} = await supabase.from("family_badges")
    .update({description:encodeBadgeDetails({...badge,showcaseAt:show ? new Date().toISOString() : undefined})})
    .match({family_code:familyCode,id:badge.id,description:encodeBadgeDetails(badge),name:badge.name})
    .eq("unlocked",true).select("id");
  if (error) throw error;
  return data.length === 1;
}

export async function awardCloudBadge(familyCode: string, badge: Badge): Promise<boolean> {
  if (badge.conditionType !== "manual" || badge.awardingAt || badge.unlocked || badge.paused) return false;
  if (badge.period) {
    const key = nextKey(badge,getLocalDateText(),0,true);
    return key ? settleSeries(familyCode,badge,key) : false;
  }
  return settleBadge(familyCode, badge);
}

export async function refreshCloudBadges(
  familyCode: string,
  tasks: Task[],
  badges: Badge[],
  exams: ExamRecord[] = [],
  ledger: PointLedger[] = [],
  startDate?: string,
  today = getLocalDateText(),
): Promise<boolean> {
  const {getValue} = badgeProgress(tasks,exams,ledger,badges,startDate,today);
  const eligible = badges.filter(b=>!b.unlocked && !b.unlockedAt && !b.paused && validBadge(b));
  const earned = new Set(badges.filter(b=>b.unlocked).map(b=>b.seriesId ?? b.id));
  const changes:Promise<boolean>[] = [];
  const issue = (b:Badge, value:number) => {
    let request:Promise<boolean> | undefined;
    if (b.period || b.levels) {
      const key = nextKey(b,today,value);
      if (key) request = settleSeries(familyCode,b,key);
    } else if (b.awardingAt || (b.conditionType !== "manual" && value >= b.conditionValue)) {
      request = settleBadge(familyCode,b);
    }
    if (request) changes.push(request.then(ok=>{
      if (ok) earned.add(b.id);
      return ok;
    }));
  };
  // Only confirmed awards count towards a surprise. Complete the base goals
  // first so the last one can unlock a collection in the same sync.
  for (const b of eligible) {
    if (!isCollectionBadge(b)) issue(b,getValue(b));
  }
  await Promise.all(changes);
  const basic = eligible.filter(b=>b.conditionType === "allBasic");
  if (basic.length) {
    const complete = allBasicEarned(badges,earned);
    for (const b of basic) issue(b,complete);
    await Promise.all(changes);
  }
  const collectors = eligible.filter(b=>b.conditionType === "collectedBadges")
    .sort((a,b)=>a.conditionValue-b.conditionValue);
  for (const b of collectors) {
    const before = changes.length;
    issue(b,earned.size);
    if (changes.length > before) await changes[before];
  }
  // Refresh even if another device won a claim or changed the target.
  return changes.length > 0;
}

function getLocalDateText(value?: string) {
  const date = value === undefined ? new Date() : new Date(value);
  if (Number.isNaN(date.getTime())) return value?.slice(0, 10) ?? "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

async function selectRows<T>(table: string, familyCode: string, order?: string, ascending = true): Promise<T[]> {
  // Within a family the daily plans are ordered by (plan_date, task_id).
  const tieBreaker = table === "family_task_deletions" || table === "family_task_daily_plans" ? "task_id" : "id";
  const rows: T[] = [];
  const seen = new Set<string>();
  const pageSize = 1000;
  let total: number | undefined;
  while (true) {
    let query = supabase.from(table).select("*", { count: "exact" }).eq("family_code", familyCode);
    if (order) query = query.order(order, { ascending });
    const { data, count, error } = await query.order(tieBreaker).range(rows.length, rows.length + pageSize - 1);
    if (error) throw error;
    // A server row cap can be smaller than pageSize. Advance by the actual page length.
    if (count != null && Number.isFinite(count)) {
      if (total !== undefined && total !== count) throw new Error("同步时记录有变化，请重新刷新。");
      total = count;
    }
    if (!data.length) {
      if (total !== undefined && rows.length !== total) throw new Error("同步数据不完整，请重新刷新。");
      return rows;
    }
    for (const row of data) {
      // Don't double-count points if the row order shifted between pages.
      const key = table === "family_task_daily_plans" ? JSON.stringify([row.plan_date, row.task_id]) : row[tieBreaker];
      if (seen.has(key)) throw new Error("同步时记录有变化，请重新刷新。");
      seen.add(key);
      rows.push(row as T);
    }
    if (total !== undefined && rows.length > total) throw new Error("同步数据不完整，请重新刷新。");
    if (rows.length === total) return rows;
  }
}

async function upsertRows(table: string, rows: object[], ignoreDuplicates = false) {
  if (rows.length === 0) return;
  const { error } = await supabase.from(table).upsert(rows, { ignoreDuplicates });
  if (error) throw error;
}

async function deleteFamilyRows(table: string, familyCode: string) {
  const { error } = await supabase.from(table).delete().eq("family_code", familyCode);
  if (error) throw error;
}

function fromTaskRow(row: TaskRow, dailyPlans?: Record<string, number>): Task {
  return {
    id: row.id,
    category: row.category,
    assignmentType: (row.assignment_type as Task["assignmentType"]) ?? "课外作业",
    title: row.title,
    ...decodeStudyData(row.description),
    plannedMinutes: row.planned_minutes ?? undefined,
    actualMinutes: row.actual_minutes ?? undefined,
    dailyPlans,
    startTime: row.start_time || undefined,
    endTime: row.end_time || undefined,
    status: row.status,
    repeatType: row.repeat_type,
    repeatDays: row.repeat_days ?? undefined,
    startDate: row.start_date,
    endDate: row.end_date ?? undefined,
    autoComplete: row.auto_complete,
    rewardPoints: row.reward_points,
    penaltyPoints: row.penalty_points,
    overduePoints: row.overdue_points,
    createdAt: row.created_at,
  };
}

function toTaskRow(familyCode: string, task: Task): TaskRow {
  return {
    id: task.id,
    family_code: familyCode,
    category: task.category,
    assignment_type: task.assignmentType ?? "课外作业",
    title: task.title,
    description: encodeStudyData(task),
    planned_minutes: task.plannedMinutes,
    actual_minutes: task.actualMinutes,
    start_time: task.startTime,
    end_time: task.endTime,
    status: task.status,
    repeat_type: task.repeatType,
    repeat_days: task.repeatDays,
    start_date: task.startDate,
    end_date: task.endDate,
    auto_complete: task.autoComplete,
    reward_points: task.rewardPoints,
    penalty_points: task.penaltyPoints,
    overdue_points: task.overduePoints,
    created_at: task.createdAt,
  };
}

function toTaskPatch(task: TaskPatch, previous?: Task) {
  return compact({
    category: task.category,
    assignment_type: task.assignmentType,
    title: task.title,
    description: editsStudyData(task) ? encodeStudyData({ ...previous, ...task }) ?? null : undefined,
    planned_minutes: task.plannedMinutes,
    actual_minutes: task.actualMinutes,
    start_time: task.startTime,
    end_time: task.endTime,
    status: task.status,
    repeat_type: task.repeatType,
    repeat_days: task.repeatDays,
    start_date: task.startDate,
    end_date: task.endDate,
    auto_complete: task.autoComplete,
    reward_points: task.rewardPoints,
    penalty_points: task.penaltyPoints,
    overdue_points: task.overduePoints,
    created_at: task.createdAt,
  });
}

function fromExamRow(row: ExamRow): ExamRecord {
  return {
    id: row.id,
    subject: row.subject,
    examType: row.exam_type ?? "单元测试",
    grade: row.grade ?? "三年级",
    semester: row.semester ?? "下学期",
    examName: row.exam_name,
    score: row.score,
    totalScore: row.total_score,
    averageScore: row.average_score ?? undefined,
    classRank: row.class_rank ?? undefined,
    gradeRank: row.grade_rank ?? undefined,
    rewardPoints: row.reward_points ?? 0,
    examDate: row.exam_date,
  };
}

function toExamRow(familyCode: string, exam: ExamRecord): ExamRow {
  return {
    id: exam.id,
    family_code: familyCode,
    subject: exam.subject,
    exam_type: exam.examType ?? "单元测试",
    grade: exam.grade ?? "三年级",
    semester: exam.semester ?? "下学期",
    exam_name: exam.examName,
    score: exam.score,
    total_score: exam.totalScore,
    average_score: exam.averageScore,
    class_rank: exam.classRank,
    grade_rank: exam.gradeRank,
    reward_points: exam.rewardPoints ?? 0,
    exam_date: exam.examDate,
  };
}

function fromBadgeRow(row: BadgeRow): Badge {
  const details = decodeBadgeDetails(row.description);
  const unlocked = row.unlocked || !!row.unlocked_at;
  if (unlocked) delete details.awardingAt;
  return {
    id: row.id,
    name: row.name,
    ...details,
    icon: row.icon,
    unlocked,
    unlockedAt: row.unlocked_at ?? undefined,
    conditionType: row.condition_type,
    conditionValue: row.condition_value,
  };
}

function toBadgeRow(familyCode: string, badge: Badge) {
  return {
    id: badge.id,
    family_code: familyCode,
    name: badge.name,
    description: encodeBadgeDetails(badge),
    icon: badge.icon,
    unlocked: badge.unlocked,
    unlocked_at: badge.unlockedAt,
    condition_type: badge.conditionType,
    condition_value: badge.conditionValue,
  };
}

// Use the existing nullable icon column so old families need no schema migration.
// Keep bare icon names readable and leave the visible description untouched.
const rewardMarker = "@homework/reward:v1:";

function encodeRewardIcon({ icon, category }: Reward) {
  if (!category && !icon?.startsWith(rewardMarker)) return icon ?? null;
  return rewardMarker + JSON.stringify([icon ?? null, category ?? null]);
}

function decodeRewardIcon(raw?: string | null) {
  if (raw?.startsWith(rewardMarker)) {
    try {
      const pair = JSON.parse(raw.slice(rewardMarker.length));
      if (Array.isArray(pair) && pair.length === 2 && pair.every(item => item === null || typeof item === "string")) {
        return { icon: pair[0] ?? undefined, category: pair[1] ?? undefined };
      }
    } catch { /* Unknown legacy icon. Leave it intact for backup and editing. */ }
  }
  return { icon: raw ?? undefined };
}

function fromRewardRow(row: RewardRow): Reward {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? undefined,
    pointsCost: row.points_cost,
    ...decodeRewardIcon(row.icon),
    enabled: row.enabled,
  };
}

function fromLedgerRow(row: LedgerRow): PointLedger {
  return {
    id: row.id,
    type: row.type,
    points: row.points,
    reason: row.reason,
    createdAt: row.created_at,
  };
}

function toLedgerRow(familyCode: string, row: PointLedger): LedgerRow {
  return {
    id: row.id,
    family_code: familyCode,
    type: row.type,
    points: row.points,
    reason: row.reason,
    created_at: row.createdAt,
  };
}

function toRewardRow(familyCode: string, reward: Reward) {
  return {
    id: reward.id,
    family_code: familyCode,
    title: reward.title,
    description: reward.description ?? null,
    points_cost: reward.pointsCost,
    icon: encodeRewardIcon(reward),
    enabled: reward.enabled,
  };
}

function fromSettingsRow(row: SettingsRow): AppSettings {
  return {
    id: row.id,
    childName: row.child_name,
    parentPassword: row.parent_password ?? "admin",
    badgeStartDate: row.badge_start_date ?? undefined,
  };
}

function fromSubjectRow(row: SubjectRow): Subject {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    showOnHome: row.show_on_home,
    sortOrder: row.sort_order,
  };
}

function toSubjectRow(familyCode: string, subject: Subject): SubjectRow {
  return {
    id: subject.id,
    family_code: familyCode,
    name: subject.name,
    color: subject.color,
    show_on_home: subject.showOnHome,
    sort_order: subject.sortOrder,
  };
}

function compact<T extends Record<string, unknown>>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as Partial<T>;
}
