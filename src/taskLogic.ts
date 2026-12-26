import type { Task } from "./types";

// The whole-minute column includes the segments, plus any time saved before
// segment tracking existed. Keep the precise remainder across pauses.
export function savedTime(task: Task) {
  const measuredMs = (task.segments ?? []).reduce((sum, segment) =>
    sum + Date.parse(segment.end) - Date.parse(segment.start), 0);
  const legacyMinutes = Math.max(0, (task.actualMinutes ?? 0) - Math.floor(measuredMs / 60000));
  return { milliseconds: measuredMs + legacyMinutes * 60000, legacyMinutes };
}

export function elapsedSeconds(task: Task, now = Date.now()) {
  const saved = savedTime(task).milliseconds;
  if (task.status !== "running" || !task.startTime) return Math.floor(saved / 1000);
  const start = new Date(task.startTime);
  if (!Number.isFinite(start.getTime())) return Math.floor(saved / 1000);
  const midnight = new Date(start);
  midnight.setHours(24, 0, 0, 0);
  const live = Math.max(0, Math.min(now, midnight.getTime()) - start.getTime());
  return Math.floor((saved + live) / 1000);
}

export function formatClock(seconds: number) {
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.map((part) => String(part).padStart(2, "0")).join(":");
}

export function getTaskElapsedMinutes(task: Task, now = Date.now()) {
  return Math.floor(elapsedSeconds(task, now) / 60);
}

export function getTaskDueDate(task: Task) {
  return task.repeatType !== "none" ? task.startDate : task.endDate || task.startDate;
}

export function completionPoints(task: Task, date: string) {
  if (!task.autoComplete) return 0;
  return getTaskDueDate(task) < date ? task.overduePoints : task.rewardPoints;
}

// Editing a title or schedule must never write a stale timer snapshot.
export function toEditableTaskPatch(task: Task) {
  return {
    category: task.category,
    assignmentType: task.assignmentType,
    title: task.title,
    description: task.description,
    plannedMinutes: task.plannedMinutes,
    repeatType: task.repeatType,
    startDate: task.startDate,
    endDate: task.endDate ?? null,
    repeatDays: task.repeatType === "weekly" ? task.repeatDays ?? null : null,
    autoComplete: task.autoComplete,
    rewardPoints: task.rewardPoints,
    penaltyPoints: task.penaltyPoints,
    overduePoints: task.overduePoints,
  };
}
