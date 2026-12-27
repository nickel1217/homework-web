import { validCompanion } from "./companionLogic.ts";
import { validatePlanner } from "./longPlan.ts";
import { validRedemption, validRedemptionRow } from "./redemptions.ts";
import type { BackupData, PointLedger } from "./types";
import { badgeCategories, badgeConditions, periodLabels, validBadge, validBadgePoints, validLevels } from "./badgeRules.ts";
import { isSessionId, isStudyDate as date, isStudyTimestamp as timestamp, isTotalSession, validSegments } from "./studyData.ts";

type Check = (value: unknown) => boolean;
type Table = Exclude<keyof BackupData, "exportedAt" | "deletedTaskIds" | "planner">;
type Row<K extends Table> = NonNullable<BackupData[K]>[number];
type Rules = { [K in Table]: Record<keyof Row<K>, Check> };

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
// PostgreSQL text rejects NUL and unpaired UTF-16 surrogates.
const text = (value: unknown): value is string => typeof value === "string" && !/[\0\uD800-\uDFFF]/u.test(value);
const required = (value: unknown): value is string => text(value) && value.trim() !== "";
const optional = (check: Check): Check => (value) => value === undefined || check(value);
const choice = (...values: string[]): Check => (value) => text(value) && values.includes(value);
const bool: Check = (value) => typeof value === "boolean";
const integer = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
const count = (value: unknown): value is number => integer(value) && value >= 0;
const score = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

const rules: Rules = {
  tasks: {
    id: required, category: required, title: required, description: optional(text),
    estimated: optional(bool), totalSessionId: optional((id) => text(id) && isSessionId(id)), segments: optional(validSegments),
    assignmentType: optional(choice("课堂作业", "课外作业")),
    plannedMinutes: optional(count), actualMinutes: optional(count), remindAt: optional(timestamp),
    dailyPlans: optional((plans) => object(plans) && Object.entries(plans).every(([day, minutes]) => date(day) && count(minutes))),
    // Older versions stored an empty string when pausing the timer.
    startTime: optional((v) => v === "" || timestamp(v)), endTime: optional(timestamp),
    status: choice("pending", "running", "paused", "completed", "expired"),
    repeatType: choice("none", "daily", "weekly"),
    repeatDays: optional((days) => Array.isArray(days) && days.every((v) => count(v) && v <= 6)),
    startDate: date, endDate: optional(date), createdAt: timestamp,
    autoComplete: bool, rewardPoints: integer, penaltyPoints: integer, overduePoints: integer,
  },
  exams: {
    id: required, subject: required, examName: required, examDate: date,
    grade: optional(required), semester: optional(required), examType: optional(required),
    score, totalScore: (value) => score(value) && value > 0, averageScore: optional(score),
    classRank: optional(count), gradeRank: optional(count), rewardPoints: optional(integer),
  },
  badges: {
    id: required, name: required, description: text, icon: required, unlocked: bool, unlockedAt: optional(timestamp),
    awardingAt: optional(timestamp), rewardPoints: optional(validBadgePoints),
    category: optional(choice(...badgeCategories)), period: optional(choice(...Object.keys(periodLabels))),
    levels: optional(validLevels), earlyTime: optional(required), scoreThreshold: optional(count),
    paused: optional(bool), lastAward: optional(required), pendingKey: optional(required),
    seriesId: optional(required), level: optional(count), periodStart: optional(date), showcaseAt: optional(timestamp),
    conditionType: choice(...badgeConditions),
    conditionValue: (value) => count(value) && value > 0,
  },
  rewards: {
    id: required, title: required, description: optional(text), pointsCost: count, icon: optional(text), enabled: bool,
    category: optional((name) => required(name) && name === name.trim() && [...name].length <= 12
      && name !== "全部" && name !== "可兑换"),
  },
  subjects: {
    id: required, name: required, color: (value) => text(value) && /^#[\da-f]{6}$/i.test(value),
    showOnHome: bool, sortOrder: integer,
  },
  ledger: {
    redemption: optional(validRedemption),
    id: required, type: choice("earn", "spend", "adjust"), points: integer, reason: text, createdAt: timestamp,
  },
  settings: {
    companion: optional(validCompanion), wishId: optional(required),
    id: required, childName: required, parentPassword: optional(required), badgeStartDate: optional(date),
    baiduOcr: optional((config) => object(config) && choice("proxy", "local")(config.mode)
      && [config.proxyUrl, config.apiKey, config.secretKey].every(optional(text))),
  },
};

const labels: Record<Table, string> = {
  tasks: "作业", exams: "成绩", badges: "成就", rewards: "奖励", subjects: "科目", ledger: "积分流水", settings: "设置",
};

function readRows<K extends Table>(table: K, rows: unknown): Row<K>[] {
  const label = labels[table];
  if (!Array.isArray(rows)) throw new Error(`备份缺少有效的“${label}”列表。`);
  const ids = new Set<string>();
  const names = new Set<string>();
  const fields = Object.entries<Check>(rules[table]);
  return rows.map((row, index) => {
    const context = `备份中“${label}”第 ${index + 1} 条`;
    if (!object(row)) throw new Error(`${context}记录无效。`);
    const result: Record<string, unknown> = {};
    for (const [field, check] of fields) {
      const value = row[field];
      // Nullable columns were exported as null in older cloud backups.
      if (table === "rewards" && (field === "description" || field === "icon") && value === null) continue;
      if (!check(value)) throw new Error(`${context}的 ${field} 字段无效。`);
      if (value !== undefined) result[field] = value;
    }
    const record = result as Row<K>;
    if (ids.has(record.id)) throw new Error(`${context}的 ID 重复。`);
    ids.add(record.id);
    if (table === "subjects" && required(row.name)) {
      if (names.has(row.name)) throw new Error(`${context}的科目名称重复。`);
      names.add(row.name);
    }
    if (table === "tasks" && row.status === "running" && !row.startTime) throw new Error(`${context}缺少计时开始时间。`);
    if (table === "ledger" && !validRedemptionRow(result as PointLedger)) throw new Error(`${context}兑换状态与积分不一致。`);
    if (table === "settings" && ["zz-companion-v1","zz-wish-v1"].includes(record.id)) throw new Error(`${context}设置标识无效。`);
    if (table === "badges") {
      if (!validBadge(result as BackupData["badges"][number])) throw new Error(`${context}目标无效。`);
      if (row.awardingAt && (row.unlocked || row.unlockedAt)) throw new Error(`${context}发放状态不一致。`);
    }
    return record;
  });
}

export function validateBackup(value: unknown): BackupData {
  if (!object(value)) throw new Error("请选择本应用导出的备份文件。");
  if (!optional(timestamp)(value.exportedAt)) throw new Error("备份的导出时间无效。");
  const backup: BackupData = {
    tasks: readRows("tasks", value.tasks),
    exams: readRows("exams", value.exams),
    badges: readRows("badges", value.badges),
    rewards: readRows("rewards", value.rewards),
    settings: readRows("settings", value.settings),
  };
  for (const [index, task] of backup.tasks.entries()) {
    if (isTotalSession(task) && (!isSessionId(task.id) || task.category !== "未分科" || task.totalSessionId
        || task.repeatType !== "none" || task.autoComplete || task.rewardPoints || task.penaltyPoints || task.overduePoints)) {
      throw new Error(`备份中“作业”第 ${index + 1} 条的总计时设置无效。`);
    }
  }
  if (value.planner !== undefined) backup.planner = validatePlanner(value.planner,backup.tasks);
  else if (backup.tasks.some(t=>t.id.startsWith("long:"))) throw new Error("备份缺少长期作业计划。");
  if (value.subjects !== undefined) backup.subjects = readRows("subjects", value.subjects);
  if (value.ledger !== undefined) backup.ledger = readRows("ledger", value.ledger);
  if (value.deletedTaskIds !== undefined) {
    const ids = value.deletedTaskIds;
    const active = new Set(backup.tasks.map((task) => task.id));
    if (!Array.isArray(ids) || !ids.every((id) => required(id) && !active.has(id))) {
      throw new Error("备份中重复作业的删除记录无效。");
    }
    backup.deletedTaskIds = [...new Set(ids)];
  }
  if (text(value.exportedAt)) backup.exportedAt = value.exportedAt;
  if (!backup.planner?.plans.length && ![backup.tasks, backup.exams, backup.badges, backup.rewards, backup.subjects, backup.ledger].some((rows) => rows?.length)) {
    throw new Error("备份中没有可恢复的学习数据，已停止导入。");
  }
  return backup;
}

export function parseBackup(source: string): BackupData {
  let value: unknown;
  try {
    value = JSON.parse(source.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("文件不是有效的 JSON，请选择本应用导出的备份文件。");
  }
  return validateBackup(value);
}
