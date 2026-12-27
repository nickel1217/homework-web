import { countsAsTask } from "./studyData.ts";
import { localDay, studyMinutesOn } from "./studyLogic.ts";
import { getTaskDueDate, savedTime } from "./taskLogic.ts";
import { shiftDay } from "./reviewLogic.ts";
import type { Task } from "./types";

export function completedDay(task: Task) {
  if (task.status !== "completed") return undefined;
  return task.endTime ? localDay(Date.parse(task.endTime)) : task.startDate;
}

export function multiDay(task: Task) {
  return task.repeatType === "none" && getTaskDueDate(task) > task.startDate;
}

export type OverdueRange = "7" | "30" | "all";

export function overdueSince(today: string, range: OverdueRange) {
  return range==="all" ? "" : shiftDay(today,-Number(range));
}

export function overdue(task: Task, today: string, since="") {
  const due=getTaskDueDate(task);
  return !task.id?.startsWith("long:") && countsAsTask(task) && task.status !== "completed" && due>=since && due<today;
}

export function visibleOn(task: Task, day: string) {
  const done = completedDay(task);
  return done === day || (task.startDate <= day && day <= getTaskDueDate(task) && (!done || day <= done));
}

// Keep the day-start balance independent of pauses, including the remainder
// of a minute from earlier days. Corrections to earlier intervals do count.
export function openingPlan(task: Task, day: string) {
  const planned = task.plannedMinutes ?? 0;
  if (day < task.startDate && completedDay(task) === day) return planned;
  if (!multiDay(task)) return day === task.startDate ? planned : 0;
  if (day < task.startDate || day > getTaskDueDate(task) || (completedDay(task) ?? day) < day) return 0;
  const boundary = Date.parse(day + "T00:00:00");
  if (!task.segments) {
    if (day === task.startDate) return planned;
    return task.dailyPlans?.[day] ?? Math.max(0, planned - (task.actualMinutes ?? 0));
  }
  const before = task.segments.reduce((sum, s) =>
    sum + Math.max(0, Math.min(boundary, Date.parse(s.end)) - Date.parse(s.start)), 0);
  return Math.max(0, planned - savedTime(task).legacyMinutes - Math.floor(before / 60000));
}

export function dailyPlan(task: Task, day: string, today = localDay(Date.now())) {
  if (multiDay(task) && day > today && day !== task.startDate) return 0;
  return openingPlan(task, day);
}

// A rolled balance is not new work. Book only the consumed budget on past
// days, and the outstanding budget once on the final/current planning day.
export function taskDay(task: Task, day: string, today: string, aggregate: boolean, now = Date.now()) {
  const minutes = studyMinutesOn(task, day, now);
  const empty = { minutes, planned: 0, total: 0, completed: 0 };
  if (!countsAsTask(task) || !visibleOn(task, day)) return empty;
  const done = completedDay(task);
  const due = getTaskDueDate(task);
  const active = today < task.startDate ? task.startDate : today < due ? today : due;
  const lastPlan = done ? (done < due ? done : due) : active;
  const opening = dailyPlan(task, day, today);
  let planned = opening;
  if (aggregate && multiDay(task)) {
    planned = day < lastPlan ? Math.min(opening, minutes) : day === lastPlan ? opening : 0;
  }
  const counted = aggregate ? day === (done ?? lastPlan) : true;
  return { minutes, planned, total: Number(counted), completed: Number(done === day) };
}
