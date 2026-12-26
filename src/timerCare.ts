import { explicitMinutes, historicalMinutes } from "./estimate.ts";
import { isTotalSession } from "./studyData.ts";
import { localClock, localDay, midnightAfter, savedRanges } from "./studyLogic.ts";
import { savedTime } from "./taskLogic.ts";
import type { Task } from "./types";

const minute = 60000;
const completedAt = (t: Task) => Date.parse(t.endTime || t.startDate || t.createdAt);

function measured(t: Task) {
  if (t.status !== "completed" || t.totalSessionId || t.estimated
    || !(t.actualMinutes && t.actualMinutes > 0 && t.actualMinutes <= 180)) return false;
  const end = t.segments?.at(-1)?.end ?? t.endTime;
  if (end && localClock(Date.parse(end)) === "00:00") return false;
  return !t.segments?.some(s => s.estimated);
}

/** Return the elapsed minute to ask about finishing, never a forced stop. */
export function smartReminderMinutes(task: Task, history: Task[]) {
  const total = isTotalSession(task);
  const fallback = (task.plannedMinutes || 25) + 5;
  const samples = history.filter(t => t.id !== task.id && measured(t) && total === isTotalSession(t));
  if (!total) {
    const explicit = explicitMinutes(task.title);
    if (explicit) return explicit + 5;
    const minutes = historicalMinutes(task, samples, 2);
    return minutes === undefined ? fallback : minutes + 5;
  }
  if (samples.length < 2) return fallback;
  const recent = samples.sort((a, b) => completedAt(b) - completedAt(a)).slice(0, 7)
    .map(t => t.actualMinutes!).sort((a, b) => a - b);
  const middle = Math.floor(recent.length / 2);
  return Math.ceil((recent[middle] + recent[Math.floor((recent.length - 1) / 2)]) / 2) + 5;
}

export type TimerIssue = {
  task: Task;
  key: string;
  date: string;
  start: number;
  end: number;
  midnight: boolean;
};

function lastRun(task: Task) {
  if (!["completed","paused","expired"].includes(task.status) || task.totalSessionId) return;
  const ranges = savedRanges(task);
  const last = ranges.at(-1);
  if (!last || !task.actualMinutes || task.actualMinutes < 1) return;
  const start = Date.parse(last.start), end = Date.parse(last.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end - start <= minute || end > midnightAfter(start)) return;
  // A guessed start can still be stopped by midnight. A corrected end is
  // strictly earlier than midnight, and should not trigger a second prompt.
  if (last.estimated && (!task.segments || end !== midnightAfter(start))) return;
  if (ranges.slice(0, -1).some(r => Date.parse(r.end) > start)) return;
  return { start, end, date: localDay(start), midnight: end === midnightAfter(start) };
}

export function timerIssues(tasks: Task[], today: string): TimerIssue[] {
  const from = new Date(today + "T12:00:00");
  from.setDate(from.getDate() - 13);
  const oldest = localDay(from.getTime());
  return tasks.flatMap(task => {
    const run = lastRun(task);
    if (!run || run.date < oldest || run.date > today) return [];
    const minutes = (run.end - run.start) / minute;
    const threshold = Math.min(180, Math.max(90, (task.plannedMinutes || 30) * 3));
    if (!run.midnight && minutes < threshold) return [];
    return [{ ...run, task, key: task.id + ":" + run.start + ":" + run.end }];
  }).sort((a,b) => b.end - a.end);
}

// Rebuild exactly the final interval, never fill earlier breaks or discard
// legacy minutes recorded before the app saved precise timer segments.
export function shortenTimer(task: Task, clock: string): Partial<Task> | undefined {
  const last = lastRun(task);
  if (!last || !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) return;
  const end = Date.parse(last.date + "T" + clock + ":00");
  if (!(end > last.start && last.end - end >= minute) || localClock(end) !== clock) return;
  const ranges = savedRanges(task);
  const stamp = new Date(end).toISOString();
  const segments = [...ranges.slice(0, -1), { ...ranges.at(-1)!, end: stamp, estimated: true }];
  const measured = segments.reduce((sum, r) => sum + Date.parse(r.end) - Date.parse(r.start), 0);
  const legacy = task.segments ? savedTime(task).legacyMinutes : 0;
  const actualMinutes = legacy + Math.floor(measured / minute);
  if (actualMinutes >= (task.actualMinutes ?? 0)) return;
  const change: Partial<Task> = { actualMinutes, segments, estimated: true };
  if (task.endTime && Date.parse(task.endTime) === last.end) change.endTime = stamp;
  return change;
}
