import { getTaskElapsedMinutes } from "./taskLogic.ts";
import type { Task } from "./types";

type Draft = Pick<Task, "category" | "title" | "plannedMinutes">;

function durationNumber(text: string) {
  if (text === "半") return 0.5;
  if (/^\d/.test(text)) return Number(text);
  const digits = "零一二三四五六七八九";
  const [tens, ones] = text.replace("两", "二").split("十");
  if (ones === undefined) return digits.indexOf(tens);
  return (tens ? digits.indexOf(tens) : 1) * 10 + (ones ? digits.indexOf(ones) : 0);
}

export function explicitMinutes(title: string): number | undefined {
  // Keep “练习 1 20 分钟” from becoming a 120-minute assignment.
  const text = title.normalize("NFKC").toLowerCase().replace(/(\d)\s+(?=\d)/g, "$1_").replace(/\s+/g, "");
  const hours = text.match(/(\d+(?:\.\d+)?|半|[一二两三四五六七八九十]+)个?(半)?(?:小时|hours?(?![a-z])|hrs?(?![a-z])|h(?![a-z]))/);
  // A bare “分” could be a score or clock time; “m” alone could be metres.
  const minutes = hours
    ? text.slice(hours.index! + hours[0].length).match(/^(\d+|[一二两三四五六七八九十]+)(?:分|minutes?\b|mins?\b|m\b)/)
    : text.match(/(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)(?:分钟|minutes?\b|mins?\b)/);
  const total = (hours ? durationNumber(hours[1]) * 60 + (hours[2] ? 30 : 0) : 0)
    + (minutes ? durationNumber(minutes[1]) : 0);
  return total > 0 && total <= 1440 ? Math.ceil(total) : undefined;
}

function titleKey({ category, title }: Draft) {
  // Ignore changing page numbers, unit numbers and dated check-in labels.
  return title.normalize("NFKC").toLowerCase().replace(category.toLowerCase(), "")
    .replace(/第?[零一二两三四五六七八九十百\d]+(?=[课页单章节题篇])/g, "")
    .replace(/[\d\p{P}\p{Z}\s]/gu, "");
}

function similar(left: string, right: string) {
  if (!left || !right) return false;
  if (left === right) return true;
  if (Math.min(left.length, right.length) < 2) return false;
  if (left.includes(right) || right.includes(left)) return true;
  // Match recurring phrases such as “背诵古诗” even when the poem changes.
  const pairs = (text: string) => new Set(Array.from({ length: text.length - 1 }, (_, i) => text.slice(i, i + 2)));
  const a = pairs(left);
  const b = pairs(right);
  const shared = [...a].filter((pair) => b.has(pair)).length;
  return shared >= 2 && 2 * shared / (a.size + b.size) >= 0.5;
}

function isMeasuredTask(task: Task) {
  return !task.id?.startsWith("session:") && !task.totalSessionId
    && !task.estimated && !task.segments?.some((segment) => segment.estimated);
}

function positive(value?: number): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0;
}

export function historicalMinutes(draft: Draft, history: Task[], minMatches = 0): number | undefined {
  const key = titleKey(draft);
  const records = history.filter((task) => task.category === draft.category && task.status === "completed"
    && isMeasuredTask(task) && positive(task.actualMinutes));
  const matches = records.filter((task) => similar(key, titleKey(task)));
  if (matches.length < minMatches) return undefined;
  // A single unrelated assignment is not a reliable baseline for a whole subject.
  if (!matches.length && records.length < 3) return undefined;
  const completedAt = (task: Task) => Date.parse(task.endTime || task.startDate || task.createdAt) || 0;
  const sample = (matches.length ? matches : records)
    .sort((a, b) => completedAt(b) - completedAt(a)).slice(0, 7)
    .map((task) => task.actualMinutes!).sort((a, b) => a - b);
  const middle = Math.floor(sample.length / 2);
  return Math.ceil((sample[middle] + sample[Math.floor((sample.length - 1) / 2)]) / 2);
}

export function predictMinutes(draft: Draft, history: Task[]): number {
  return explicitMinutes(draft.title) ?? historicalMinutes(draft, history)
    ?? (positive(draft.plannedMinutes) ? Math.ceil(draft.plannedMinutes) : 25);
}

export function remainingMinutes(tasks: Task[], history: Task[], now = Date.now()): number {
  return tasks.reduce((sum, task) => {
    // A partially timed assignment still has work left even if an earlier segment was estimated.
    if (task.id?.startsWith("session:") || task.status === "completed") return sum;
    const planned = positive(task.plannedMinutes) ? task.plannedMinutes : predictMinutes(task, history);
    return sum + Math.max(0, Math.ceil(planned - getTaskElapsedMinutes(task, now)));
  }, 0);
}

export function finishLabel(minutes: number, now = Date.now()): string {
  const end = new Date(now + (positive(minutes) ? Math.ceil(minutes) * 60000 : 0));
  const calendarDay = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = (calendarDay(end) - calendarDay(new Date(now))) / 86400000;
  const prefix = days === 0 ? "" : days === 1 ? "明天 " : days + " 天后 ";
  return prefix + end.toTimeString().slice(0, 5);
}
