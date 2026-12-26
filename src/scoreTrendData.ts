import type { ExamRecord, Subject } from "./types";

type DayScore = { score: number; exams: ExamRecord[] };
export type ScoreDay = { date: string; scores: Array<DayScore | undefined> };

const roundScore = (value: number) => Math.round(value * 10) / 10;

function dailyScore(exams: ExamRecord[]): DayScore {
  // Average each exam's percentage with equal weight. Round only the final value.
  const total = exams.reduce((sum, exam) => sum + (exam.score * 100) / exam.totalScore, 0);
  return { score: roundScore(total / exams.length), exams };
}

export function buildScoreTrend(exams: ExamRecord[], subjects: Subject[]) {
  const visible = new Set(subjects.map(({ name }) => name));
  const dates = new Map<string, Map<string, ExamRecord[]>>();
  for (const exam of exams) {
    if (!visible.has(exam.subject) || !/^\d{4}-\d{2}-\d{2}$/.test(exam.examDate)) continue;
    if (!Number.isFinite(exam.totalScore) || exam.totalScore <= 0 ||
        !Number.isFinite(exam.score) || exam.score < 0 || exam.score > exam.totalScore) continue;
    const day = dates.get(exam.examDate) ?? new Map<string, ExamRecord[]>();
    const group = day.get(exam.subject) ?? [];
    group.push(exam);
    day.set(exam.subject, group);
    dates.set(exam.examDate, day);
  }

  const history: ScoreDay[] = [...dates].sort(([a], [b]) => a.localeCompare(b)).map(([date, groups]) => ({
    date,
    scores: subjects.map(({ name }) => {
      const exams = groups.get(name);
      return exams && dailyScore(exams);
    }),
  }));
  // Limit complete dates and keep prior days available for same-subject comparisons.
  const rows = history.slice(-12);
  const series = subjects.flatMap((subject, index) => {
    const subjectDays = history.filter((row) => row.scores[index]);
    const last = subjectDays.at(-1);
    if (!last || last.date < rows[0].date) return [];
    const latest = last.scores[index]!;
    const previous = subjectDays.at(-2)?.scores[index];
    const delta = previous ? roundScore(latest.score - previous.score) : null;
    return [{ subject, index, date: last.date, latest, delta, days: subjectDays.slice(-12) }];
  });
  return { rows, series };
}

export function scoreTicks(values: number[]) {
  if (!values.length) return [0, 25, 50, 75, 100];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const step = max - min <= 15 ? 5 : max - min <= 30 ? 10 : 20;
  const lower = Math.max(0, (Math.floor(min / step) - 1) * step);
  const upper = Math.min(100, Math.max(lower + step * 3, (Math.ceil(max / step) + 1) * step));
  const start = Math.min(lower, upper - step * 3);
  return Array.from({ length: (upper - start) / step + 1 }, (_, index) => start + index * step);
}
