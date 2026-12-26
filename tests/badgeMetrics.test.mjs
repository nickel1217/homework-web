import test from "node:test";
import assert from "node:assert/strict";
import { extraConditions, extraStats } from "../src/badgeMetrics.ts";

const sunday = "2026-03-08";
const date = n => "2026-03-" + String(n).padStart(2, "0");
const at = (n, time) => new Date(date(n) + "T" + time).toISOString();
const segment = (n, from, to) => ({ start: at(n, from), end: at(n, to) });
const task = (n, fields = {}) => ({
  id: "task-" + n, startDate: date(n), category: "语文", title: "背诵古诗",
  status: "completed", endTime: at(n, "19:59"), ...fields,
});
const exam = (n, score, totalScore = 100, subject = "数学", examType = "单元测试") =>
  ({ examDate: date(n), score, totalScore, subject, examType });
const stats = (tasks = [], exams = [], options = {}) => extraStats(
  tasks, exams, new Set(options.days), options.from ?? "", options.today ?? sunday,
  options.time, options.threshold,
);

test("every additional condition has a numeric starting value and a description", () => {
  const empty = stats();
  assert.deepEqual(Object.keys(empty).sort(), extraConditions.map(c => c.value).sort());
  for (const { value, label, hint } of extraConditions) {
    assert.equal(empty[value], 0, value);
    assert.ok(label && hint);
  }
});

test("early starts and focus count saved real intervals, including total timers and paused work", () => {
  const tasks = [
    task(1, { id: "session:one", segments: [segment(1, "17:00", "17:15"), segment(1, "17:30", "17:50")] }),
    task(1, { totalSessionId: "session:one", actualMinutes: 35 }),
    task(2, { status: "paused", segments: [segment(2, "18:00:00", "18:14:59")] }),
    task(3, { segments: [{ ...segment(3, "16:00", "16:40"), estimated: true }] }),
    task(4, { status: "running", startTime: at(4, "12:30"), endTime: undefined }),
    task(5, { startTime: at(5, "17:55"), endTime: at(5, "18:10"), actualMinutes: 15 }),
    task(6, { status: "paused", segments: [segment(6, "17:20", "17:30"), segment(6, "17:35", "17:45")] }),
    task(7, { actualMinutes: 30, endTime: at(7, "17:00") }), // no reliable start
  ];
  assert.equal(stats(tasks).earlyStarts, 3);
  assert.equal(stats(tasks).focusSessions, 3);
  assert.equal(stats(tasks, [], { time: "17:20" }).earlyStarts, 1);
  assert.equal(stats(tasks, [], { time: "18:01" }).earlyStarts, 4);
  assert.equal(stats(tasks, [], { from: date(5) }).focusSessions, 1);
});

test("completed homework days and whole weeks exclude empty weeks, pending work and late completions", () => {
  const tasks = [
    task(1, { id: "session:only" }),
    task(2, { endTime: at(2, "20:00") }),
    task(3), task(3, { endTime: at(4, "08:00") }),
    task(4, { totalSessionId: "session:combined" }),
    task(4, { id: "session:combined" }),
    task(5, { endTime: undefined }),
    task(6), task(6),
  ];
  assert.equal(stats(tasks).earlyFinishes, 2);
  assert.equal(stats(tasks, [], { today: date(7) }).perfectWeeks, 0);
  assert.equal(stats(tasks).perfectWeeks, 1);
  assert.equal(stats([...tasks, task(8, { endTime: at(9, "08:00") })]).perfectWeeks, 0);
  const incomplete = stats([...tasks, task(6, { status: "pending" })]);
  assert.equal(incomplete.earlyFinishes, 1);
  assert.equal(incomplete.perfectWeeks, 0);
});

test("subject and recitation badges count marked tasks; planning only credits measured work within 20%", () => {
  const tasks = [
    ...[8, 12, 13, 7].map(actualMinutes => task(2, { plannedMinutes: 10, actualMinutes })),
    task(3, { plannedMinutes: 10, actualMinutes: 10, estimated: true, category: "英语" }),
    task(4, { plannedMinutes: 10, actualMinutes: 10, totalSessionId: "session:x", category: "数学", title: "口算" }),
    task(4, { id: "session:x", plannedMinutes: 10, actualMinutes: 10 }),
    task(5, { status: "pending" }), task(6, { status: "expired" }),
    task(9), // future
  ];
  const result = stats(tasks);
  assert.equal(result.accuratePlans, 2);
  assert.equal(result.recitations, 5);
  assert.equal(result["subject:语文"], 4);
  assert.equal(result["subject:数学"], 1);
  assert.equal(result["subject:英语"], 1);
});

test("scores use exact percentage and same-day means, preserving the longest run and ignoring future data", () => {
  const exams = [
    exam(1, 90), exam(1, 70), // 80
    exam(2, 68, 80), // 85
    exam(3, 89.99), exam(4, 86), exam(5, 87), exam(6, 87),
    exam(7, 110), exam(8, 0, 0), exam(9, 100),
  ];
  const result = stats([], exams);
  assert.deepEqual(stats([], [...exams].reverse()), result);
  assert.equal(result.scoreGains, 1);
  assert.equal(result.personalBests, 2);
  assert.equal(result.risingStreak, 2);
  assert.equal(result.scoreRebounds, 1);
  assert.equal(result.subjectsImproved, 1);
  assert.equal(result.fullScores, 0);
  assert.equal(result.stableScores, 5);
  assert.equal(stats([], exams, { threshold: 87 }).stableScores, 2);
  assert.equal(stats([], exams, { threshold: 90 }).stableScores, 0);
});

test("only like-for-like exams count; first scores, ties, and gains outside core subjects do not fill the trio", () => {
  const exams = [
    exam(1, 50), exam(2, 100, 100, "数学", "月考"), exam(3, 25, 50),
    exam(1, 80, 100, "英语"), exam(2, 82, 100, "英语"),
    exam(1, 80, 100, "科学"), exam(2, 100, 100, "科学"),
    exam(1, 80, 100, "语文"), exam(2, 90, 100, "语文"),
  ];
  const result = stats([], exams);
  assert.equal(result.scoreGains, 2);
  assert.equal(result.personalBests, 3);
  assert.equal(result.subjectsImproved, 2);
  assert.equal(result.fullScores, 2);
  assert.equal(stats([], [...exams, exam(4, 52)]).subjectsImproved, 3);
  assert.equal(stats([], exams, { from: date(2) }).subjectsImproved, 0);
});

test("return streaks need a prior learning day and a gap; anniversaries use calendar years", () => {
  const days = [date(1), date(2), date(3), date(5), date(6), date(8), date(9)];
  assert.equal(stats([], [], { days }).comebackDays, 2);
  assert.equal(stats([], [], { days: days.slice(0, 3) }).comebackDays, 0);
  assert.equal(stats([], [], { days, from: date(5) }).comebackDays, 1);
  assert.equal(stats([], [], { days, from: "2025-03-09" }).anniversaries, 0);
  assert.equal(stats([], [], { days, from: "2025-03-08" }).anniversaries, 1);
  assert.equal(stats([task(3)], [exam(2, 75)], { today: "2027-03-02" }).anniversaries, 1);
  assert.equal(stats([task(3)], [exam(2, 75)], { today: "2028-03-01", days }).anniversaries, 2);
});
