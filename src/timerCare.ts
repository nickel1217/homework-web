import { explicitMinutes, historicalMinutes } from "./estimate.ts";
import { isTotalSession } from "./studyData.ts";
import { closeRun, localClock, localDay, midnightAfter, runningStart, savedRanges, studyRanges, type Segment } from "./studyLogic.ts";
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
  index: number;
  key: string;
  date: string;
  start: number;
  end: number;
  midnight: boolean;
};

export function reminderStamp(task: Task, history: Task[], start: number) {
  const remaining = smartReminderMinutes(task, creditedTasks(history)) - (creditedTasks([task])[0].actualMinutes ?? 0);
  return new Date(start + Math.min(65, Math.max(5, remaining)) * minute).toISOString();
}

// Save the deadline with each start, so sleeping tabs and other devices make
// the same decision. Previously started clocks without a deadline stop at midnight.
export function guardRun(task: Task, now: number) {
  const start = runningStart(task);
  if (!Number.isFinite(start)) return;
  const reminder = Date.parse(task.remindAt ?? "");
  const midnight = midnightAfter(start);
  const limit = Math.min(midnight, reminder > start ? reminder + 10 * minute : Infinity);
  if (now < limit) return;
  const change = closeRun(task, limit, isTotalSession(task) && now >= midnight);
  const last = change.segments.at(-1);
  if (last) last.review = "pending";
  return change;
}

function needsReview(task: Task, segment: Segment) {
  if (segment.review) return segment.review === "pending";
  const start = Date.parse(segment.start), end = Date.parse(segment.end);
  if (end - start <= minute) return false;
  if (end === midnightAfter(start)) return true;
  const threshold = Math.min(180, Math.max(90, (task.plannedMinutes || 30) * 3));
  return !segment.estimated && end - start >= threshold * minute;
}

// Never replace the raw task in the offline queue or a backup with this view.
export function creditedTasks(tasks: Task[]) {
  return tasks.map(task => {
    const segments = savedRanges(task);
    const accepted = segments.filter(s => !needsReview(task,s));
    if (accepted.length === segments.length) return task;
    const legacy = task.segments ? savedTime(task).legacyMinutes : 0;
    const actualMinutes = legacy + Math.floor(savedTime({ ...task, segments:accepted, actualMinutes:0 }).milliseconds / minute);
    return {...task, segments:accepted, actualMinutes};
  });
}

export function recordedRuns(tasks: Task[], today: string) {
  const runs: (TimerIssue & { pending:boolean })[] = [];
  for (const task of tasks) {
    savedRanges(task).forEach((segment,index)=>{
      const start = Date.parse(segment.start), end = Date.parse(segment.end);
      const date = localDay(start);
      if (!Number.isFinite(start) || !Number.isFinite(end) || date > today || end <= start) return;
      runs.push({task,index,date,start,end,midnight:end===midnightAfter(start),
        pending:needsReview(task,segment),key:task.id+":"+start+":"+end});
    });
  }
  return runs.sort((a,b)=>b.end-a.end);
}

export function correctRun(tasks: Task[], run: TimerIssue, start: number, end: number, now = Date.now()) {
  const { task,index } = run;
  const ranges = savedRanges(task);
  const original = ranges[index];
  if (!original || Date.parse(original.start)!==run.start || Date.parse(original.end)!==run.end) return;
  const edited = start!==run.start || end!==run.end;
  if (edited) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end<=start || end>now
      || localDay(start)!==run.date || end>midnightAfter(start)) return;
    for (const other of tasks) {
      if (studyRanges(other,now).some((s,i) => !(task.id===other.id && index===i)
        && start<Date.parse(s.end) && end>Date.parse(s.start))) return;
    }
    if ((index>0 && Date.parse(ranges[index-1].end)>start)
      || (index+1<ranges.length && Date.parse(ranges[index+1].start)<end)) return;
  }
  const segments = [...ranges];
  const stamp = new Date(end).toISOString();
  segments[index] = {...original, start:new Date(start).toISOString(), end:stamp,
    estimated:edited || original.estimated, review:"confirmed"};
  const legacy = task.segments ? savedTime(task).legacyMinutes : 0;
  const actualMinutes = legacy + Math.floor(savedTime({...task,segments,actualMinutes:0}).milliseconds/minute);
  const patch: Partial<Task> = {segments, actualMinutes, estimated:segments.some(s=>s.estimated)};
  if (task.status==="completed" && index===ranges.length-1) {
    if (task.endTime && Date.parse(task.endTime)===run.end) patch.endTime=stamp;
    if (task.startTime && Date.parse(task.startTime)===run.start) patch.startTime=new Date(start).toISOString();
  }
  return patch;
}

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
  return { index:ranges.length-1, start, end, date: localDay(start), midnight: end === midnightAfter(start) };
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
