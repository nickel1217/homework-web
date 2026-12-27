import { countsAsTask, isStudyDate, isTotalSession } from "./studyData.ts";
import { localClock, localDay, midnightAfter, savedRanges, studyMinutesOn } from "./studyLogic.ts";
import type { Badge, ExamRecord, PointLedger, Task } from "./types";

export type ReviewData = {
  tasks: Task[];
  exams: ExamRecord[];
  badges: Badge[];
  ledger: PointLedger[];
  today: string;
  deletedTaskIds?: Set<string>;
};

export function shiftDay(date: string, delta: number) {
  const day = new Date(date + "T12:00:00");
  day.setDate(day.getDate() + delta);
  return localDay(day.getTime());
}

export function monthStart(date: string, delta = 0) {
  const first = new Date(date.slice(0, 7) + "-01T12:00:00");
  first.setMonth(first.getMonth() + delta);
  return localDay(first.getTime());
}

export const mondayOffset = (date: string) => (new Date(date + "T12:00:00").getDay() + 6) % 7;
export const weekStart = (date: string) => shiftDay(date, -mondayOffset(date));

type ReviewSpan = { from: number; to: number; label: string; estimated: boolean; confirmed: boolean };
export type ReviewDay = {
  date: string;
  work: { task: Task; done: boolean }[];
  timeline: ReviewSpan[];
  completed: number;
  minutes: number;
  bySubject: Map<string, number>;
  status: "complete" | "partial" | "timed" | "empty";
  badges: Badge[];
  ledger: PointLedger[];
  suspicious: boolean;
};

function emptyDay(date: string): ReviewDay {
  return { date, work: [], timeline: [], completed: 0, minutes: 0, bySubject: new Map(),
    status: "empty", badges: [], ledger: [], suspicious: false };
}

function addTime(day: ReviewDay, task: Task, minutes: number) {
  if (!(minutes > 0 && Number.isFinite(minutes))) return;
  day.minutes += minutes;
  if (!isTotalSession(task)) {
    day.bySubject.set(task.category, (day.bySubject.get(task.category) ?? 0) + minutes);
  }
}

// Only visit the visible dates touched by each task. A combined timer owns
// its elapsed minutes; checking off its assignments adds no invented ranges.
export function reviewDays(data: ReviewData, start: string, end: string) {
  const days = new Map<string, ReviewDay>();
  for (let date = start; date <= end && date <= data.today; date = shiftDay(date, 1)) {
    days.set(date, emptyDay(date));
  }
  for (const task of data.tasks) {
    if (data.deletedTaskIds?.has(task.id) || !isStudyDate(task.startDate) || task.startDate > data.today) continue;
    const completed = task.status === "completed"
      ? (task.endTime ? localDay(Date.parse(task.endTime)) : task.startDate) : "";
    const scheduledEnd = task.repeatType === "none" && task.endDate ? task.endDate : task.startDate;
    const last = completed && completed < scheduledEnd ? completed : scheduledEnd;
    const touched = new Set<string>();
    // A check-off from an overdue task belongs to its actual completion day.
    if (completed && days.has(completed)) touched.add(completed);
    if (days.has(task.startDate)) touched.add(task.startDate);
    const total = isTotalSession(task);
    if (!total) {
      const first = task.startDate < start ? start : task.startDate;
      for (let date = first; days.has(date) && date <= last; date = shiftDay(date, 1)) {
        touched.add(date);
      }
    }
    for (const range of savedRanges(task)) {
      const from = Date.parse(range.start), to = Date.parse(range.end);
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) continue;
      let cursor = Math.max(from, Date.parse(start + "T00:00:00"));
      while (cursor < to) {
        const date = localDay(cursor);
        const day = days.get(date);
        if (!day) break;
        const stop = Math.min(to, midnightAfter(cursor));
        touched.add(date);
        day.timeline.push({ from: cursor, to: stop, label: total ? "总计时" : task.category + " · " + task.title,
          estimated: !!range.estimated, confirmed:range.review==="confirmed" });
        if (range.review!=="confirmed" && to - from > 180 * 60000) day.suspicious = true;
        cursor = stop;
      }
    }
    for (const date of touched) {
      const day = days.get(date)!;
      const done = completed === date;
      if (countsAsTask(task) && (done || (date >= task.startDate && date <= last))) {
        day.work.push({ task, done });
        if (done) day.completed++;
      }
      // Pass no live time to the shared minute allocator, even for a paused
      // segment inside an assignment whose timer is currently running.
      addTime(day, task, studyMinutesOn(task, date, -Infinity));
    }
  }
  for (const badge of data.badges) {
    if (badge.unlocked && badge.unlockedAt) days.get(localDay(Date.parse(badge.unlockedAt)))?.badges.push(badge);
  }
  for (const row of data.ledger) {
    if (row.points) days.get(localDay(Date.parse(row.createdAt)))?.ledger.push(row);
  }
  for (const day of days.values()) {
    const hasTime = day.minutes > 0 || day.timeline.length > 0;
    day.status = day.completed > 0 && day.completed === day.work.length ? "complete"
      : day.completed || (hasTime && day.bySubject.size > 0) ? "partial" : hasTime ? "timed" : "empty";
    day.timeline.sort((a, b) => a.from - b.from);
    day.suspicious ||= (day.minutes > 360 && (!day.timeline.length || day.timeline.some(s=>!s.confirmed)))
      || day.timeline.some((s, i, list) => i > 0 && s.from < list[i - 1].to);
  }
  return days;
}

// Compare percentages for the same subject and exam type, never raw marks
// from tests with different maxima. Same-day results have equal weight.
function scoreNote(exams: ExamRecord[], start: string, end: string) {
  const groups = new Map<string, Map<string, number[]>>();
  for (const exam of exams) {
    if (exam.examDate > end || !isStudyDate(exam.examDate) || !Number.isFinite(exam.totalScore)
      || !(exam.totalScore > 0 && exam.score >= 0 && exam.score <= exam.totalScore)) continue;
    const key = exam.subject + " · " + (exam.examType || "单元测试");
    const group = groups.get(key) ?? new Map<string, number[]>();
    const day = group.get(exam.examDate) ?? [];
    day.push(exam.score * 100 / exam.totalScore);
    group.set(exam.examDate, day);
    groups.set(key, group);
  }
  let latest = "", note = "";
  for (const [key, group] of groups) {
    const dates = [...group.keys()].sort().slice(-3);
    if (dates.length < 3 || dates[2] < start || dates[2] <= latest) continue;
    const scores = dates.map(date => {
      const values = group.get(date)!;
      return Math.round(values.reduce((a, b) => a + b, 0) * 10 / values.length) / 10;
    });
    if (scores[0] < scores[1] && scores[1] < scores[2]) {
      note = key + "，最近三个考试日的百分制均分在提高：" + scores.join(" → ") + "。";
      latest = dates[2];
    }
  }
  return note;
}

function summarize(days: ReviewDay[]) {
  const timed = days.filter(day => day.minutes > 0 && !day.suspicious);
  const minutes = timed.reduce((sum, day) => sum + day.minutes, 0);
  const complete = days.filter(day => day.status === "complete");
  const early = complete.filter(day => day.work.every(({ task }) => task.endTime && localClock(Date.parse(task.endTime)) < "20:00"));
  return {
    timed, minutes, early: early.length, complete: complete.length,
    average: timed.length ? Math.round(minutes / timed.length) : 0,
    learned: days.filter(day => day.status !== "empty").length,
    homework: days.reduce((sum, day) => sum + day.completed, 0),
  };
}

function subjectNote(current: ReviewDay[], previous: ReviewDay[]) {
  const subjects = new Set(current.flatMap(d => [...d.bySubject.keys()]));
  let largest = 0, result = "";
  for (const name of subjects) {
    const sample = (days: ReviewDay[]) => days.map(d => d.bySubject.get(name) ?? 0).filter(n => n > 0);
    const now = sample(current), then = sample(previous);
    if (now.length < 2 || then.length < 2) continue;
    const mean = (numbers: number[]) => Math.round(numbers.reduce((a, b) => a + b, 0) / numbers.length);
    const delta = mean(now) - mean(then);
    if (Math.abs(delta) >= 5 && Math.abs(delta) > largest) {
      largest = Math.abs(delta);
      result = name + "有计时的日子里，平均用时从上周同期的 " + mean(then) + " 分钟变成 " + mean(now) + " 分钟。";
    }
  }
  return result;
}

export function weeklyReport(data: ReviewData, date: string) {
  const start = weekStart(date);
  const finish = shiftDay(start, 6);
  const end = finish > data.today ? data.today : finish;
  const lastEnd = shiftDay(end, -7);
  const all = [...reviewDays(data, shiftDay(start, -7), end).values()];
  const current = all.filter(d => d.date >= start);
  const now = summarize(current), previous = summarize(all.filter(d => d.date <= lastEnd));
  const difference = now.timed.length >= 2 && previous.timed.length >= 2 ? now.average - previous.average : null;
  const notes: string[] = [];
  if (now.complete) {
    notes.push(now.complete + " 天把作业全部打勾了" + (now.early ? "，其中 " + now.early + " 天在晚上 8 点前完成。" : "。"));
  }
  const score = scoreNote(data.exams, start, end);
  if (score) notes.push(score);
  const subject = subjectNote(now.timed, previous.timed);
  if (subject) notes.push(subject);
  const planned = current.filter(d => !d.suspicious).flatMap(d => d.work)
    .filter(({ task, done }) => done && task.plannedMinutes && task.actualMinutes && !task.totalSessionId
      && !task.estimated && !task.segments?.some(s => s.estimated));
  if (planned.length >= 3) {
    const longer = planned.filter(({task}) => task.actualMinutes! > task.plannedMinutes! * 1.2);
    notes.push(longer.length
      ? "有计划和单独计时的 " + planned.length + " 项作业中，" + longer.length + " 项比预计多用 20% 以上。下次可以多留些时间。"
      : "有计划和单独计时的 " + planned.length + " 项作业，都没超过计划用时的 120%。");
  }
  if (!notes.length) {
    notes.push(now.learned ? "每一次学习都算数，只记总时间也能点亮日历。" : "还没有学习记录。休息也很重要，准备好了再出发！");
  }
  return { start, end, current, now, difference, notes, flagged: current.filter(d => d.suspicious).length };
}
