import { extraConditions, extraStats } from "./badgeMetrics.ts";
import { isStudyDate, isStudyTimestamp, isTotalSession } from "./studyData.ts";
import { localDay, midnightAfter } from "./studyLogic.ts";
import { savedTime } from "./taskLogic.ts";
import type { Badge, BadgeCategory, BadgeLevel, BadgePeriod, ExamRecord, PointLedger, Task } from "./types";

export const badgeConditions = [
  "completedTasks", "studyMinutes", "completedDays", "perfectDays", "consecutiveDays",
  "examsAbove90", "examsAbove95", "pointsEarned", "currentPoints", "rewardsRedeemed",
  "activeDays", "activeStreak", "bestWeekDays", "manual", "collectedBadges", "allBasic",
  ...extraConditions.map(c=>c.value),
] as const;

export const badgeCategories = ["学习习惯", "学习进步", "自主能力", "学科成就", "隐藏成就"] as const;
export const periodLabels: Record<BadgePeriod,string> = { daily: "每日", weekly: "每周", monthly: "每月" };

export function badgeCategory({category,conditionType:type}: Badge): BadgeCategory {
  if (category) return category;
  if (type.startsWith("subject:")) return "学科成就";
  if (["examsAbove90","examsAbove95","scoreGains","personalBests","risingStreak","subjectsImproved","scoreRebounds","stableScores","fullScores"].includes(type)) return "学习进步";
  if (type === "manual") return "自主能力";
  return "学习习惯";
}

export function allowedPeriods(type: string): BadgePeriod[] {
  // Avoid paying again on the same balance, lifetime milestone, or unchanging record.
  if (["currentPoints", "anniversaries", "collectedBadges", "allBasic", "perfectWeeks", "comebackDays"].includes(type)) return [];
  if (["scoreGains","personalBests","risingStreak","subjectsImproved","scoreRebounds","stableScores"].includes(type)) return ["weekly","monthly"];
  return ["daily","weekly","monthly"];
}

export function maxBadgeTarget(type: string, period?: BadgePeriod) {
  if (type === "manual" || type === "allBasic") return 1;
  if (type === "subjectsImproved") return 3;
  if (period && type === "risingStreak") return period === "weekly" ? 6 : 30;
  if (type === "bestWeekDays") return period === "daily" ? 1 : 7;
  if (period && ["activeDays", "activeStreak", "completedDays", "consecutiveDays", "perfectDays", "earlyFinishes", "earlyStarts", "stableScores"].includes(type)) {
    return {daily:1, weekly:7, monthly:31}[period];
  }
  return 2147483647;
}

export function validBadgeTarget(type: unknown, target: unknown) {
  return typeof type === "string" && badgeConditions.some((key) => key === type)
    && typeof target === "number" && Number.isInteger(target) && target > 0 && target <= maxBadgeTarget(type);
}

export function validBadgePoints(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 999;
}

type BadgeDetails = Omit<Badge, "id"|"name"|"icon"|"conditionType"|"conditionValue"|"unlocked"|"unlockedAt">;
const marker = "@homework/badge:v1:";

export function validLevels(levels: unknown): levels is BadgeLevel[] {
  return Array.isArray(levels) && levels.length >= 2 && levels.length <= 7
    && levels.every((item, i) => item && typeof item.name === "string" && !!item.name.trim()
      && !/[\0\uD800-\uDFFF]/u.test(item.name) && Number.isInteger(item.target)
      && item.target > (i ? levels[i-1].target : 0) && validBadgePoints(item.points))
    && new Set(levels.map(item => item.name.trim())).size === levels.length;
}

function validDetails(b: BadgeDetails) {
  return typeof b?.description === "string" && (b.rewardPoints === undefined || validBadgePoints(b.rewardPoints))
    && [b.awardingAt, b.showcaseAt].every(at=>at === undefined || isStudyTimestamp(at))
    && (b.category === undefined || badgeCategories.includes(b.category))
    && (b.period === undefined || Object.hasOwn(periodLabels, b.period))
    && (b.levels === undefined || (!b.period && validLevels(b.levels)))
    && (b.earlyTime === undefined || /^([01]\d|2[0-3]):[0-5]\d$/.test(b.earlyTime))
    && (b.scoreThreshold === undefined || (Number.isInteger(b.scoreThreshold) && b.scoreThreshold >= 1 && b.scoreThreshold <= 100))
    && (b.seriesId === undefined || (typeof b.seriesId === "string" && !!b.seriesId.trim()))
    && (b.paused === undefined || typeof b.paused === "boolean")
    && (b.level === undefined || (Number.isInteger(b.level) && b.level >= 1 && b.level <= 7))
    && (b.periodStart === undefined || isStudyDate(b.periodStart))
    && [b.lastAward,b.pendingKey].every(key=>key === undefined || (b.period ? isStudyDate(key) :
       !!b.levels && /^[1-7]$/.test(key) && Number(key) <= b.levels.length));
}

export function validBadge(b: Badge) {
  if (!validDetails(b) || !validBadgeTarget(b.conditionType,b.conditionValue)
    || (b.period && (!allowedPeriods(b.conditionType).includes(b.period) || b.conditionValue > maxBadgeTarget(b.conditionType,b.period)))
    || (b.levels && (!b.levels.every(l=>validBadgeTarget(b.conditionType,l.target))
      || b.levels[0].target !== b.conditionValue || b.levels[0].points !== b.rewardPoints))
    || (b.awardingAt && (b.unlocked || b.unlockedAt)) || (b.showcaseAt && !b.unlocked)) return false;
  if (b.seriesId) return b.unlocked && !b.levels && !b.paused && !b.lastAward && !b.pendingKey
    && (b.level ? !b.period && !b.periodStart : !!b.period && !!b.periodStart);
  if (b.level || b.periodStart) return false;
  if (b.levels || b.period) return !b.unlocked && !b.unlockedAt && !!b.pendingKey === !!b.awardingAt
    && (!b.pendingKey || (!b.paused && (!b.lastAward || b.pendingKey > b.lastAward)))
    && (!b.period || [b.pendingKey,b.lastAward].every(key=>!key || periodStart(b.period!,key) === key));
  return !b.lastAward && !b.pendingKey && !b.paused;
}

// Keep original key order for compare-and-set updates, including v1 awards in progress.
export function encodeBadgeDetails(b: BadgeDetails) {
  const { description, rewardPoints, awardingAt, category, period, levels, earlyTime, scoreThreshold,
    lastAward, pendingKey, paused, seriesId, level, periodStart, showcaseAt } = b;
  const data = { rewardPoints, awardingAt, category, period, levels, earlyTime, scoreThreshold,
    lastAward, pendingKey, paused, seriesId, level, periodStart, showcaseAt };
  if (Object.values(data).every(v=>v === undefined) && !description.startsWith(marker)) return description;
  return marker + JSON.stringify({ description, ...data });
}

export function decodeBadgeDetails(raw: string): BadgeDetails {
  const plain = { description: raw };
  if (!raw.startsWith(marker)) return plain;
  try {
    const details = JSON.parse(raw.slice(marker.length));
    if (!validDetails(details) || encodeBadgeDetails(details) !== raw) return plain;
    return details;
  } catch {
    return plain;
  }
}

export type BadgeStats = Record<string, number>;

export function periodStart(period: BadgePeriod, today: string) {
  if (period === "daily") return today;
  if (period === "monthly") return today.slice(0,8) + "01";
  const day = new Date(today + "T12:00:00");
  day.setDate(day.getDate() - (day.getDay() + 6) % 7);
  return localDay(day.getTime());
}

function statKey(badge:Badge) {
  const { conditionType:type, period, earlyTime, scoreThreshold } = badge;
  const option = type === "earlyStarts" ? earlyTime : type === "stableScores" ? scoreThreshold : undefined;
  return [period,type,option].filter(Boolean).join(":");
}

export function badgeValue(badge:Badge, stats:BadgeStats) {
  return stats[statKey(badge)] ?? stats[badge.conditionType] ?? 0;
}

// Only records from this period qualify. Old work resumed today counts for
// the day it was completed, and saved minutes are split at local midnight.
function periodStats(tasks:Task[], exams:ExamRecord[], ledger:PointLedger[], start:string, today:string, earlyTime?:string, threshold?:number) {
  if (start > today) return {} as BadgeStats;
  const inRange = (d:string)=>d >= start && d <= today;
  const records = tasks.filter(t=>t.startDate <= today);
  const byCompletion = records.map(t=>{
    if (t.status !== "completed" || !t.endTime) return t;
    return { ...t, startDate:localDay(Date.parse(t.endTime)) };
  }).filter(t=>inRange(t.startDate));
  const rangeExams = exams.filter(e=>inRange(e.examDate));
  const stats = getBadgeStats(byCompletion,rangeExams,ledger.filter(e=>inRange(localDay(Date.parse(e.createdAt)))),start,today,earlyTime,threshold);
  // A multi-day task must not move an entire week's time into today's goal.
  const active = new Set([...activeDates(records,start)].filter(inRange));
  const calendar = calendarStats(active);
  stats.activeDays = active.size;
  stats.activeStreak = calendar.longest;
  stats.bestWeekDays = calendar.bestWeekDays;
  stats.studyMinutes = 0;
  const first = new Date(start + "T00:00:00").getTime();
  const end = midnightAfter(new Date(today + "T00:00:00").getTime());
  for (const t of records) {
    const day = !t.segments && t.status === "completed" && t.endTime ? localDay(Date.parse(t.endTime)) : t.startDate;
    if (inRange(day)) stats.studyMinutes += savedTime(t).legacyMinutes;
    let before = 0, through = 0;
    for (const segment of t.segments ?? []) {
      const from = Date.parse(segment.start), to = Date.parse(segment.end);
      before += Math.max(0,Math.min(to,first) - from);
      through += Math.max(0,Math.min(to,end) - from);
    }
    stats.studyMinutes += Math.floor(through/60000) - Math.floor(before/60000);
  }
  const byPlan = records.filter(t=>inRange(t.startDate) && !isTotalSession(t));
  const planned = new Set(byPlan.map(t=>t.startDate));
  for (const t of byPlan) {
    if (t.status !== "completed" || (t.endTime && localDay(Date.parse(t.endTime)) > today)) planned.delete(t.startDate);
  }
  stats.perfectDays = planned.size;
  const {earlyStarts,earlyFinishes,focusSessions} = extraStats(records,rangeExams,active,start,today,earlyTime,threshold);
  return {...stats, earlyStarts, earlyFinishes, focusSessions} as BadgeStats;
}

export function isCollectionBadge(b:Badge) {
  return b.conditionType === "collectedBadges" || b.conditionType === "allBasic";
}

export function allBasicEarned(badges:Badge[], earnedIds:Set<string>) {
  const basic = badges.filter(b=>!b.seriesId && !b.paused && badgeCategory(b) !== "隐藏成就" && !isCollectionBadge(b));
  return Number(basic.length > 0 && basic.every(b=>earnedIds.has(b.id)));
}

/** Share the same snapshot and calendar bounds for the editor, home and settlement. */
export function badgeProgress(tasks:Task[], exams:ExamRecord[], ledger:PointLedger[], badges:Badge[], startDate?:string, today = localDay(Date.now())) {
  const stats = getBadgeStats(tasks,exams,ledger,startDate,today);
  const earnedIds = new Set(badges.filter(b=>b.unlocked).map(b=>b.seriesId ?? b.id));
  stats.collectedBadges = earnedIds.size;
  stats.allBasic = allBasicEarned(badges,earnedIds);
  const cache = new Map<string,BadgeStats>();
  function getValue(b:Badge) {
    const key = statKey(b);
    if (Object.hasOwn(stats,key)) return stats[key];
    const start = b.period ? periodStart(b.period,today) : "";
    const scope = [start,b.earlyTime,b.scoreThreshold].join("/");
    let group = cache.get(scope);
    if (!group) {
      group = start ? periodStats(tasks,exams,ledger,startDate && startDate > start ? startDate : start,today,b.earlyTime,b.scoreThreshold)
        : getBadgeStats(tasks,exams,ledger,startDate,today,b.earlyTime,b.scoreThreshold);
      cache.set(scope,group);
    }
    return group[b.conditionType] ?? 0;
  }
  for (const b of badges) {
    if (!b.seriesId && !b.unlocked) stats[statKey(b)] = getValue(b);
  }
  return {stats,getValue,today};
}

// A series keeps a small cursor on its rule row; each successful step or
// calendar period also has its own read-only badge and stable ledger key.
export function nextKey(b:Badge, today:string, value:number, manual = false) {
  if (b.pendingKey) return b.pendingKey;
  if (b.paused || b.unlocked || b.unlockedAt || b.seriesId) return;
  if (b.levels) {
    const reached = b.levels.filter(l=>l.target <= value).length;
    if (reached > Number(b.lastAward ?? 0)) return String(reached);
  } else if (b.period && (b.conditionType === "manual" ? manual : value >= b.conditionValue)) {
    const key = periodStart(b.period,today);
    if (!b.lastAward || b.lastAward < key) return key;
  }
}

export function levelGoal(rule:Badge, number:number):Badge {
  const step = rule.levels![number-1];
  return {...rule, name:rule.name+" · "+step.name, level:number, conditionValue:step.target, rewardPoints:step.points};
}

export function seriesAwards(rule:Badge, key:string, at:string):Badge[] {
  const awards:Badge[] = [];
  const start = rule.levels ? Number(rule.lastAward ?? 0)+1 : 1;
  const end = rule.levels ? Number(key) : 1;
  for (let i=start; i<=end; i++) {
    const value = rule.levels ? levelGoal(rule,i) : rule;
    const id = rule.id + (rule.levels ? "~level-" + i : "~" + rule.period + "-" + key);
    awards.push({
      id, name:value.name, icon:value.icon, description:value.description, category:value.category,
      conditionType:value.conditionType, conditionValue:value.conditionValue, rewardPoints:getBadgeRewardPoints(value),
      earlyTime:value.earlyTime, scoreThreshold:value.scoreThreshold,
      unlocked:true, unlockedAt:at, seriesId:rule.id, level:value.level,
      period:rule.period, periodStart:rule.period ? key : undefined,
    });
  }
  return awards;
}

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

export function getBadgeStats(tasks: Task[], exams: ExamRecord[] = [], ledger: PointLedger[] = [], startDate?: string,
  today = localDay(Date.now()), earlyTime?: string, scoreThreshold?: number): BadgeStats {
  const inRange = (date:string)=>date <= today && (!startDate || date >= startDate);
  const current = tasks.filter(t=>t.startDate <= today && (!t.endTime || localDay(Date.parse(t.endTime)) <= today));
  const records = current.filter(t=>inRange(t.startDate));
  const scopedTasks = records.filter((task) => !isTotalSession(task));
  const scopedExams = exams.filter(e=>inRange(e.examDate));
  const scopedLedger = ledger.filter(row=>inRange(localDay(Date.parse(row.createdAt))));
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
  const active = new Set([...activeDates(current, startDate ?? "")].filter(inRange));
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
    ...extraStats(current, scopedExams, active, startDate ?? "", today, earlyTime, scoreThreshold),
  };
}
