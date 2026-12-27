import { shiftDay, mondayOffset } from "./reviewLogic.ts";
import { localDay } from "./studyLogic.ts";
import { toEditableTaskPatch } from "./taskLogic.ts";
import type { Task } from "./types";

export function seriesId(task: Task) {
  return task.id.startsWith("repeat:") ? task.id.split(":")[1] : task.id;
}

export function seriesFrom(task: Task, tasks: Task[], from = task.startDate) {
  return tasks.filter(t => seriesId(t) === seriesId(task) && t.startDate >= from);
}

function matches(task: Task, day: string) {
  return task.repeatType === "daily" || !!task.repeatDays?.includes(mondayOffset(day));
}

function dates(task: Task, today: string, first = task.startDate) {
  if (task.repeatType === "none") return [task.startDate];
  const end = task.endDate || shiftDay(task.startDate > today ? task.startDate : today, 90);
  const result: string[] = [];
  for (let day = first; day <= end; day = shiftDay(day, 1)) {
    if (matches(task, day)) result.push(day);
    if (day === end) break;
  }
  return result;
}

function occurrence(task: Task, day: string, id: string): Task {
  const { title, category, description, assignmentType, plannedMinutes, repeatType, repeatDays,
    endDate, autoComplete, rewardPoints, penaltyPoints, overduePoints } = task;
  return { id, title, category, description, assignmentType, plannedMinutes, repeatType, repeatDays,
    startDate: day, endDate, autoComplete, rewardPoints, penaltyPoints, overduePoints,
    createdAt: new Date().toISOString(), status: "pending", actualMinutes: 0 };
}

const instanceId = (task: Task, day: string) => "repeat:" + seriesId(task) + ":" + day;

export function buildRepeatSeriesTasks(task: Task, today = localDay(Date.now())) {
  if (task.repeatType === "none") return [task];
  return dates(task, today).map((day, i) => occurrence(task, day, i ? instanceId(task, day) : task.id));
}

// A series is materialized, not a template replayed on every load. Only extend
// the tail of open schedules; never refill a gap left by an individual edit.
export function extendRepeats(tasks: Task[], deleted: Set<string>, today: string) {
  const tails = new Map<string, Task>();
  const firstDays = new Map<string,string>();
  const ids = new Set(tasks.map(t => t.id));
  for (const t of tasks) {
    if (deleted.has(t.id) || (t.repeatType==="none" && !t.id.startsWith("repeat:"))) continue;
    const key = seriesId(t);
    if (!firstDays.has(key) || firstDays.get(key)! > t.startDate) firstDays.set(key,t.startDate);
    if (!tails.has(key) || tails.get(key)!.startDate < t.startDate) tails.set(key, t);
  }
  const creates: Task[] = [];
  for (const [key, tail] of tails) {
    if (tail.repeatType==="none" || tail.endDate || deleted.has("stop:" + key)) continue;
    // Old, manually shortened series may have no tombstones. Do not restart
    // them just because a few historical occurrences have survived.
    if (tail.startDate < today && shiftDay(firstDays.get(key)!,77)>tail.startDate) continue;
    // A legacy series deleted from the middle has an entire tombstoned tail.
    const start = shiftDay(tail.startDate, 1);
    const nextDates = dates({...tail, endDate:shiftDay(start, 27)}, today, start);
    if (nextDates.length && nextDates.every(day => deleted.has(instanceId(tail, day)))) continue;
    if (tail.startDate >= shiftDay(today, 90)) continue;
    for (const day of dates({...tail, endDate:shiftDay(today, 90)}, today, start < today ? today : start)) {
      const id = instanceId(tail, day);
      if (!ids.has(id) && !deleted.has(id)) creates.push(occurrence(tail, day, id));
    }
  }
  return creates;
}

export function reschedule(current: Task, draft: Task, tasks: Task[], deleted: Set<string>, today: string) {
  const targets = seriesFrom(current, tasks);
  const wanted = new Set(dates(draft, today));
  const hasDates = wanted.size > 0;
  const updates: {task:Task; patch:ReturnType<typeof toEditableTaskPatch>}[] = [];
  const remove: Task[] = [];
  const creates: Task[] = [];
  const ids = new Set(tasks.map(t => t.id));
  for (const task of targets) {
    const day = task.startDate;
    const keep = wanted.delete(day);
    if (!keep) {
      if (task.status === "pending" && !task.actualMinutes && !task.segments?.length && !task.startTime) remove.push(task);
      continue;
    }
    if (task.status !== "completed") updates.push({task,patch:toEditableTaskPatch({...draft,startDate:day})});
  }
  for (const day of wanted) {
    const id = instanceId(current, day);
    if (!ids.has(id) && !deleted.has(id)) creates.push(occurrence(draft, day, id));
  }
  return { updates, remove, creates, hasDates };
}
