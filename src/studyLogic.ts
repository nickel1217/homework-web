import type { Task } from "./types";
import { isTotalSession } from "./studyData.ts";
import { savedTime } from "./taskLogic.ts";

export type Segment = NonNullable<Task["segments"]>[number];

export function localDay(time: number) {
  const date = new Date(time);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export function localClock(time: number) {
  return new Date(time).toTimeString().slice(0, 5);
}

export function midnightAfter(time: number) {
  return new Date(time).setHours(24, 0, 0, 0);
}

export function makeSession(now: number, minutes: number): Task {
  return {
    id: "session:" + crypto.randomUUID(), title: "总计时", category: "未分科",
    startDate: localDay(now), createdAt: new Date(now).toISOString(), repeatType: "none",
    plannedMinutes: minutes, status: "pending", actualMinutes: 0, autoComplete: false,
    rewardPoints: 0, penaltyPoints: 0, overduePoints: 0,
  };
}

export function savedRanges(task: Task): Segment[] {
  if (task.segments) return task.segments;
  if (task.status !== "completed" || task.totalSessionId || !task.endTime) return [];
  const end = Date.parse(task.endTime);
  let start = Date.parse(task.startTime ?? "");
  if (!Number.isFinite(end)) return [];
  const ms = (task.actualMinutes ?? 0) * 60000;
  // Legacy timestamps may span a break or only cover the final resumed timer.
  const estimated = !Number.isFinite(start) || start >= end || (ms > 0 && Math.abs(end - start - ms) > 60000);
  if (estimated) start = end - ms;
  if (start >= end) return [];
  return [{ start: new Date(start).toISOString(), end: task.endTime, estimated: estimated || !!task.estimated }];
}

export function runningStart(task: Task) {
  return task.status === "running" && task.startTime ? Date.parse(task.startTime) : NaN;
}

export function studyRanges(task: Task, now = Date.now()): (Segment & {running?: boolean})[] {
  const ranges = savedRanges(task);
  const start = runningStart(task);
  if (!Number.isFinite(start) || now <= start) return ranges;
  return [...ranges, {
    start: task.startTime!, end: new Date(Math.min(midnightAfter(start), now)).toISOString(),
    estimated: task.estimated, running: true,
  }];
}

// Validate an added or corrected interval without colliding with a paused segment
// (including an earlier segment on the very same task).
export function intervalError(tasks: Task[], start: number, end: number, now: number, editingRun?: string) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return "结束时间要晚于开始时间。";
  if (end > now) return "只能记录已经过去的时间。";
  if (localDay(start) !== localDay(now)) return "请选择今天的时间。";
  for (const task of tasks) {
    const prior = savedRanges(task);
    if (prior.some((r) => start < Date.parse(r.end) && end > Date.parse(r.start))
      || (task.id !== editingRun && runningStart(task) < end && midnightAfter(runningStart(task)) > start)) {
      return "和「" + task.title + "」的计时重合了，请调整时间。";
    }
  }
  return "";
}

export function closeRun(task: Task, end: number, finish: boolean, start = runningStart(task), estimated = false) {
  const active = Number.isFinite(start);
  const until = active ? Math.max(start, Math.min(midnightAfter(start), end)) : end;
  const segments = [...(task.segments ?? [])];
  if (active && until > start) segments.push({
    start: new Date(start).toISOString(), end: new Date(until).toISOString(),
    estimated: estimated || !!task.estimated,
  });
  const actualMinutes = Math.floor((savedTime(task).milliseconds + (active ? until - start : 0)) / 60000);
  return {
    status: finish ? "completed" as const : "paused" as const, actualMinutes, segments,
    startTime: finish && active ? new Date(start).toISOString() : null,
    ...(finish ? { endTime: new Date(until).toISOString() } : {}),
    estimated: segments.some(r => !!r.estimated),
  };
}

export function studyMinutesOn(task: Task, date: string, now = Date.now()) {
  // Keep legacy minutes on their original date, not on the day a timer resumes.
  const oldDate = !task.segments && task.status === "completed" && task.endTime
    ? localDay(Date.parse(task.endTime)) : task.startDate;
  const legacy = date === oldDate ? savedTime(task).legacyMinutes : 0;
  if (!task.segments?.length && task.status !== "running") return legacy;

  // Credit a full minute on the day it is reached. Subtract cumulative totals
  // so a partial minute carried across midnight is neither lost nor counted twice.
  const dayStart = Date.parse(date + "T00:00:00");
  const dayEnd = midnightAfter(dayStart);
  let before = 0, through = 0;
  for (const range of studyRanges(task, now)) {
    const start = Date.parse(range.start);
    const end = Date.parse(range.end);
    before += Math.max(0, Math.min(end, dayStart) - start);
    through += Math.max(0, Math.min(end, dayEnd) - start);
  }
  return legacy + Math.floor(through / 60000) - Math.floor(before / 60000);
}

export function suggestSplit(tasks: Task[], minutes: number) {
  if (!tasks.length || minutes < tasks.length) return [];
  const weights = tasks.map(t => Math.max(1, (t.plannedMinutes ?? 20) - (t.actualMinutes ?? 0)));
  const sum = weights.reduce((a,b) => a+b,0);
  let remaining = minutes;
  return weights.map((weight, i) => {
    const value = i === weights.length - 1 ? remaining : Math.max(1, Math.min(remaining - (tasks.length - i - 1), Math.round(minutes * weight / sum)));
    remaining -= value;
    return value;
  });
}

export function reminderDue(task: Task, elapsed: number, snoozeUntil: number, now: number, suggested?:number) {
  if (task.status !== "running" || now < snoozeUntil) return false;
  const threshold = isTotalSession(task) && !task.plannedMinutes ? 30 : (task.plannedMinutes || 25) + 5;
  return elapsed >= (suggested ?? threshold) * 60;
}
