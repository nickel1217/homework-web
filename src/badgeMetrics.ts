import { isStudyDate, isTotalSession } from "./studyData.ts";
import { localClock, localDay, savedRanges } from "./studyLogic.ts";
import type { ExamRecord, Task } from "./types";

const subjects = ["语文", "数学", "英语", "科学", "阅读"] as const;
const scoreHint = "同科同类按百分制比较，同日多场取平均。";

export const extraConditions = [
  { value: "earlyStarts", label: "按约定提前开始", unit: "天", hint: "约定时间前开始计时并保存，含总计时，不含估算。一天只算一次。" },
  { value: "earlyFinishes", label: "晚八点前完成作业", unit: "天", hint: "当天安排的作业全部在当天 20:00 前完成。只记总时间时，需要勾选完成的作业。" },
  { value: "accuratePlans", label: "用时接近计划", unit: "项", hint: "完成作业时，实测用时与计划相差不超过 20%。不含估算或合并计时。" },
  { value: "focusSessions", label: "连续专注 15 分钟", unit: "次", hint: "一段计时连续达到 15 分钟算一次，含总计时，不含估算和未保存的时间。" },
  { value: "perfectWeeks", label: "整周作业全完成", unit: "周", hint: "从周一到周日，有布置作业且本周内全部完成。周日开始结算，没作业的周不计。" },
  { value: "comebackDays", label: "中断后连续学习", unit: "天", hint: "学习记录中断至少一天后，从再次学习算起，保留最长连续天数。" },
  { value: "scoreGains", label: "成绩进步至少 5 分", unit: "次", hint: scoreHint + "比上次提高 5 分或更多。" },
  { value: "personalBests", label: "成绩刷新纪录", unit: "次", hint: scoreHint + "超过此前最好成绩，首次不计。" },
  { value: "risingStreak", label: "连续进步", unit: "次", hint: scoreHint + "每次高于上一次，保留最长纪录。" },
  { value: "subjectsImproved", label: "语数英有进步", unit: "科", hint: scoreHint + "语文、数学、英语各有一次提升算三科。" },
  { value: "scoreRebounds", label: "成绩回升", unit: "次", hint: scoreHint + "一次下降后，下一次就有进步。" },
  { value: "stableScores", label: "连续达到目标分", unit: "次", hint: scoreHint + "连续达到设定的分数，保留最长纪录。" },
  { value: "fullScores", label: "考到满分", unit: "次", hint: "每场考试的分数正好等于满分就算一次。" },
  { value: "recitations", label: "完成背诵作业", unit: "项", hint: "完成标题中含有「背诵」的作业。" },
  { value: "anniversaries", label: "成长周年", unit: "年", hint: "从勋章统计起点算起；若未设置，从最早一条作业、学习或考试记录算起。" },
  ...subjects.map(subject => ({
    value: `subject:${subject}`, label: `完成${subject}作业`, unit: "项",
    hint: `完成科目为「${subject}」的作业，合并计时时勾选完成也算。`,
  })),
] as const;

function scoreStats(exams: ExamRecord[], threshold: number) {
  // Exams store a date, not a time. Never infer improvement from the arbitrary
  // order in which Supabase happens to return two tests on the same day.
  type Days = Map<string, { sum: number; count: number }>;
  const groups = new Map<string, { subject: string; days: Days }>();
  let fullScores = 0;
  for (const exam of exams) {
    if (!(exam.totalScore > 0 && exam.score >= 0 && exam.score <= exam.totalScore)) continue;
    if (exam.score === exam.totalScore) fullScores++;
    if (!exam.subject) continue;
    const key = JSON.stringify([exam.subject, exam.examType ?? "单元测试"]);
    const days: Days = groups.get(key)?.days ?? new Map();
    const day = days.get(exam.examDate) ?? { sum: 0, count: 0 };
    day.sum += exam.score * 100 / exam.totalScore;
    day.count++;
    days.set(exam.examDate, day);
    groups.set(key, { subject: exam.subject, days });
  }

  const improved = new Set<string>();
  let scoreGains = 0, personalBests = 0, risingStreak = 0, scoreRebounds = 0, stableScores = 0;
  // Allow floating-point noise, not rounding to the nearest displayed score.
  const epsilon = 1e-10;
  for (const { subject, days } of groups.values()) {
    let previous: number | undefined;
    let best = -Infinity, rising = 0, stable = 0, dropped = false;
    for (const date of [...days.keys()].sort()) {
      const { sum, count } = days.get(date)!;
      const score = sum / count;
      stable = score + epsilon >= threshold ? stable + 1 : 0;
      stableScores = Math.max(stableScores, stable);
      if (previous !== undefined) {
        const change = score - previous;
        if (change + epsilon >= 5) scoreGains++;
        if (score > best + epsilon) personalBests++;
        if (change > epsilon) {
          if (["语文", "数学", "英语"].includes(subject)) improved.add(subject);
          if (dropped) scoreRebounds++;
          risingStreak = Math.max(risingStreak, ++rising);
        } else rising = 0;
        dropped = change < -epsilon;
      }
      best = Math.max(best, score);
      previous = score;
    }
  }
  return { scoreGains, personalBests, risingStreak, scoreRebounds, stableScores, fullScores, subjectsImproved: improved.size };
}

// Calendar labels are compared on a UTC axis, independent of local DST.
const dayIndex = (date: string) => Date.parse(date + "T00:00:00Z") / 86400000;

function longestReturn(days: string[]) {
  let previous: number | undefined;
  let streak = 0, best = 0;
  for (const date of days.sort()) {
    const index = dayIndex(date);
    if (previous !== undefined && index > previous + 1) streak = 1;
    else if (streak) streak++;
    best = Math.max(best, streak);
    previous = index;
  }
  return best;
}

function fullYears(start: string, today: string) {
  if (!start || start > today) return 0;
  return Number(today.slice(0, 4)) - Number(start.slice(0, 4)) - Number(today.slice(5) < start.slice(5));
}

export function extraStats(
  tasks: Task[], exams: ExamRecord[], active: Set<string>, startDate = "", today: string,
  earlyTime = "18:00", scoreThreshold = 85,
): Record<string, number> {
  const inRange = (date: string) => isStudyDate(date) && date >= startDate && date <= today;
  const early = new Set<string>();
  const finishedEarly = new Map<string, boolean>();
  const weeks = new Map<number, boolean>();
  const bySubject: Record<string, number> = Object.fromEntries(subjects.map(subject => ["subject:" + subject, 0]));
  const todayIndex = dayIndex(today);
  let accuratePlans = 0, focusSessions = 0, recitations = 0;
  let first = "";
  for (const task of tasks) {
    for (const range of savedRanges(task)) {
      if (range.estimated) continue;
      const from = Date.parse(range.start);
      const day = localDay(from);
      const duration = Date.parse(range.end) - from;
      if (!inRange(day) || !(duration > 0)) continue;
      if (localClock(from) < earlyTime) early.add(day);
      if (duration >= 15 * 60000) focusSessions++;
    }
    if (!inRange(task.startDate)) continue;
    const date = task.startDate;
    if (!first || date < first) first = date;
    if (isTotalSession(task)) continue;
    const done = task.status === "completed";
    const end = Date.parse(task.endTime ?? "");
    const endDay = Number.isFinite(end) ? localDay(end) : "";
    const beforeEight = done && endDay === date && localClock(end) < "20:00";
    finishedEarly.set(date, (finishedEarly.get(date) ?? true) && beforeEight);
    const index = dayIndex(date);
    const sunday = index + (7 - new Date(date).getUTCDay()) % 7;
    if (sunday <= todayIndex) {
      const onTime = done && (!endDay || dayIndex(endDay) <= sunday);
      weeks.set(sunday, (weeks.get(sunday) ?? true) && onTime);
    }

    if (!done || endDay > today) continue;
    const subject = "subject:" + task.category;
    if (Object.hasOwn(bySubject, subject)) bySubject[subject]++;
    if (task.title?.includes("背诵")) recitations++;
    const planned = task.plannedMinutes ?? 0, actual = task.actualMinutes ?? 0;
    if (!task.totalSessionId && !task.estimated && !task.segments?.some(s => s.estimated)
        && planned > 0 && Math.abs(actual - planned) * 5 <= planned) accuratePlans++;
  }
  const tests = exams.filter(exam => inRange(exam.examDate));
  const days = [...active].filter(inRange);
  if (!startDate) {
    for (const date of [...days, ...tests.map(exam => exam.examDate)]) {
      if (!first || date < first) first = date;
    }
  }
  return {
    ...bySubject, ...scoreStats(tests, scoreThreshold), accuratePlans, focusSessions, recitations,
    earlyStarts: early.size, earlyFinishes: [...finishedEarly.values()].filter(Boolean).length,
    perfectWeeks: [...weeks.values()].filter(Boolean).length,
    comebackDays: longestReturn(days), anniversaries: fullYears(startDate || first, today),
  };
}
