import { isStudyTimestamp, isTotalSession } from "./studyData.ts";
import { localDay, midnightAfter } from "./studyLogic.ts";
import { savedTime } from "./taskLogic.ts";
import type { Badge, ExamRecord, PointLedger, Task } from "./types";

export const badgeConditions = [
  "completedTasks", "studyMinutes", "completedDays", "perfectDays", "consecutiveDays",
  "examsAbove90", "examsAbove95", "pointsEarned", "currentPoints", "rewardsRedeemed",
  "activeDays", "activeStreak", "bestWeekDays", "manual",
] as const;

export function validBadgeTarget(type: unknown, target: unknown) {
  return badgeConditions.some((key) => key === type)
    && typeof target === "number" && Number.isInteger(target) && target > 0 && target <= 2147483647
    && (type !== "bestWeekDays" || target <= 7) && (type !== "manual" || target === 1);
}

export function validBadgePoints(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 999;
}

type BadgeDetails = Pick<Badge, "description" | "rewardPoints" | "awardingAt">;
const marker = "@homework/badge:v1:";

// The existing text column remains plain for legacy rules. Escape descriptions
// beginning with the marker, so user text never becomes an award instruction.
export function encodeBadgeDetails({ description, rewardPoints, awardingAt }: BadgeDetails) {
  if (rewardPoints === undefined && !awardingAt && !description.startsWith(marker)) return description;
  return marker + JSON.stringify({ description, rewardPoints, awardingAt });
}

export function decodeBadgeDetails(raw: string): BadgeDetails {
  const plain = { description: raw };
  if (!raw.startsWith(marker)) return plain;
  try {
    const details = JSON.parse(raw.slice(marker.length));
    if (typeof details?.description !== "string"
        || (details.rewardPoints !== undefined && !validBadgePoints(details.rewardPoints))
        || (details.awardingAt !== undefined && !isStudyTimestamp(details.awardingAt))
        || encodeBadgeDetails(details) !== raw) return plain;
    return details;
  } catch {
    return plain;
  }
}

export type BadgeStats = Record<string, number>;

export function getBadgeRewardPoints(badge: Pick<Badge, "conditionType" | "conditionValue" | "rewardPoints">) {
  if (validBadgePoints(badge.rewardPoints)) return badge.rewardPoints;
  const value = Math.max(1, badge.conditionValue);
  const rewards: Record<string, number> = {
    activeDays: Math.min(30, Math.max(2, value * 2)),
    activeStreak: Math.min(40, Math.max(3, value * 3)),
    bestWeekDays: 2 * value,
    manual: 5,
    completedTasks: Math.min(30, Math.max(2, Math.ceil(value / 5) * 2)),
    studyMinutes: Math.min(30, Math.max(3, Math.ceil(value / 60) * 3)),
    completedDays: Math.min(30, Math.max(3, Math.ceil(value / 3) * 3)),
    perfectDays: Math.min(36, Math.max(5, Math.ceil(value / 2) * 4)),
    consecutiveDays: Math.min(40, Math.max(6, value * 2)),
    examsAbove90: Math.min(30, Math.max(5, value * 5)),
    examsAbove95: Math.min(40, Math.max(8, value * 8)),
    pointsEarned: Math.min(30, Math.max(3, Math.ceil(value / 20) * 3)),
    currentPoints: Math.min(30, Math.max(3, Math.ceil(value / 30) * 3)),
    rewardsRedeemed: Math.min(30, Math.max(5, value * 5)),
  };
  return rewards[badge.conditionType] ?? 5;
}

// Learning days and homework days are intentionally different. Count saved
// intervals only, including estimates; never turn an open timer into a badge.
function activeDates(tasks: Task[], startDate: string) {
  const days = new Set<string>();
  const saved = new Map<string, number>();
  const add = (day: string, duration: number) => {
    if (day < startDate || !(duration > 0)) return;
    const ms = (saved.get(day) ?? 0) + duration;
    saved.set(day, ms);
    if (ms >= 60000) days.add(day);
  };
  for (const task of tasks) {
    const endDate = task.endTime ? localDay(Date.parse(task.endTime)) : task.startDate;
    if (task.status === "completed" && !isTotalSession(task) && endDate >= startDate) days.add(endDate);
    const legacyDay = !task.segments && task.status === "completed" ? endDate : task.startDate;
    add(legacyDay, savedTime(task).legacyMinutes * 60000);
    for (const range of task.segments ?? []) {
      const from = Date.parse(range.start);
      const until = Date.parse(range.end);
      // Timers stop at midnight; a time-zone change can split the interval.
      const boundary = midnightAfter(from);
      add(localDay(from), Math.min(until, boundary) - from);
      if (until > boundary) add(localDay(boundary), until - boundary);
    }
  }
  return days;
}

function calendarStats(days: Set<string>) {
  let longest = 0, streak = 0, bestWeekDays = 0, weekDays = 0;
  let previous = -Infinity, previousWeek = -Infinity;
  for (const day of [...days].sort()) {
    // Use date labels, not elapsed local hours: DST days need not last 24h.
    const index = Date.parse(day + "T00:00:00Z") / 86400000;
    if (!Number.isFinite(index)) continue;
    const week = Math.floor((index + 3) / 7); // 1970-01-01 was a Thursday.
    weekDays = week === previousWeek ? weekDays + 1 : 1;
    bestWeekDays = Math.max(bestWeekDays, weekDays);
    streak = index === previous + 1 ? streak + 1 : 1;
    longest = Math.max(longest, streak);
    previous = index;
    previousWeek = week;
  }
  return { longest, bestWeekDays };
}

function meetsScore(exam: ExamRecord, threshold: number) {
  return exam.totalScore > 0 && exam.score <= exam.totalScore && exam.score * 100 >= threshold * exam.totalScore;
}

export function getBadgeStats(tasks: Task[], exams: ExamRecord[] = [], ledger: PointLedger[] = [], startDate?: string): BadgeStats {
  const records = startDate ? tasks.filter((task) => task.startDate >= startDate) : tasks;
  const scopedTasks = records.filter((task) => !isTotalSession(task));
  const scopedExams = startDate ? exams.filter((exam) => exam.examDate >= startDate) : exams;
  const scopedLedger = startDate ? ledger.filter((row) => localDay(Date.parse(row.createdAt)) >= startDate) : ledger;
  const completedTasks = scopedTasks.filter((task) => task.status === "completed").length;
  const studyMinutes = records.reduce((sum, task) => sum + (task.actualMinutes ?? 0), 0);
  const completedDates = new Set(scopedTasks.filter((task) => task.status === "completed").map((task) => (task.endTime ? localDay(Date.parse(task.endTime)) : task.startDate)));
  const tasksByDate = new Map<string, Task[]>();
  for (const task of scopedTasks) {
    const list = tasksByDate.get(task.startDate) ?? [];
    list.push(task);
    tasksByDate.set(task.startDate, list);
  }
  const perfectDays = [...tasksByDate.values()].filter((items) => items.length > 0 && items.every((task) => task.status === "completed")).length;
  const consecutiveDays = calendarStats(completedDates).longest;
  const active = activeDates(tasks, startDate ?? "");
  const { longest: activeStreak, bestWeekDays } = calendarStats(active);
  const examsAbove90 = scopedExams.filter((exam) => meetsScore(exam, 90)).length;
  const examsAbove95 = scopedExams.filter((exam) => meetsScore(exam, 95)).length;
  const pointsEarned = scopedLedger.filter((row) => row.points > 0).reduce((sum, row) => sum + row.points, 0);
  const currentPoints = ledger.reduce((sum, row) => sum + row.points, 0);
  const rewardsRedeemed = scopedLedger.filter((row) => row.type === "spend").length;
  return {
    completedTasks, studyMinutes, completedDays: completedDates.size, perfectDays, consecutiveDays,
    examsAbove90, examsAbove95, pointsEarned, currentPoints, rewardsRedeemed,
    activeDays: active.size, activeStreak, bestWeekDays,
  };
}
