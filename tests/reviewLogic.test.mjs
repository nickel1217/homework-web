import assert from "node:assert/strict";
import test from "node:test";
import { monthStart, mondayOffset, reviewDays, shiftDay, weeklyReport, weekStart } from "../src/reviewLogic.ts";

const today = "2026-03-04"; // Wednesday
const data = (tasks = [], extras = {}) => ({ today, tasks, exams: [], badges: [], ledger: [], ...extras });
const iso = (day, clock) => new Date(day + "T" + clock).toISOString();
const range = (day, start, end) => ({ start: iso(day, start), end: iso(day, end) });
const homework = (startDate, actualMinutes = 0, patch = {}) => ({
  id: startDate, title: "练习", category: "数学", repeatType: "none", startDate, status: "completed",
  actualMinutes, ...patch,
});
const current = tasks => reviewDays(data(tasks), today, today).get(today);

test("calendar navigation respects local weekdays and leap years across month boundaries", () => {
  assert.equal(weekStart("2026-01-01"), "2025-12-29");
  assert.equal(monthStart("2025-01-31", -1), "2024-12-01");
  assert.equal(shiftDay("2024-03-01", -1), "2024-02-29");
  assert.equal(shiftDay("2026-03-08", 1), "2026-03-09");
  assert.equal(mondayOffset("2026-03-01"), 6);
  assert.equal(reviewDays(data(), "2026-03-01", "2026-03-31").size, 4);
});

test("daily status distinguishes empty, timed, partly and fully completed without double-counting combined sessions", () => {
  const pending = homework(today, 0, { id: "pending", status: "pending" });
  const total = homework(today, 30, { id: "session:one", segments: [range(today, "17:00","17:30")] });
  const linked = homework(today, 0, { totalSessionId: total.id, endTime: iso(today,"17:30") });
  assert.equal(current([pending]).status, "empty");
  assert.equal(current([total]).status, "timed");
  assert.equal(current([total, linked, pending]).status, "partial");
  const day = current([total, linked]);
  assert.equal(day.status, "complete");
  assert.equal(day.minutes, 30);
  assert.equal(day.completed, 1);
  assert.equal(day.work.length, 1);
  assert.equal(day.timeline.length, 1);
  assert.equal(day.bySubject.size, 0);
  assert.equal(current([total, { ...linked, actualMinutes: 7 }]).minutes, 37);
});

test("midnight splits preserve partial minutes and paused progress without including a live timer", () => {
  const yesterday = shiftDay(today,-1);
  const saved = { start: iso(yesterday, "23:58:30"), end: iso(today, "00:03:30"), estimated: true };
  const item = homework(yesterday, 5, { segments: [saved], status: "running", startTime: iso(today, "18:00"), endDate: today });
  const days = reviewDays(data([item]), yesterday, today);
  assert.equal(days.get(yesterday).minutes, 1);
  assert.equal(days.get(today).minutes, 4);
  assert.equal(days.get(today).status, "partial");
  assert.equal(days.get(today).timeline.length, 1);
  assert.equal(days.get(today).timeline[0].from, Date.parse(iso(today, "00:00")));
  assert.equal(days.get(yesterday).timeline[0].to, days.get(today).timeline[0].from);
  assert.equal(days.get(today).timeline[0].estimated, true);
});

test("deleted repeats, expired work, actual completion date, points and awards use the correct day", () => {
  const yesterday = shiftDay(today, -1);
  const spent = { points: -20, createdAt: iso(today, "00:01") };
  const earned = { unlocked: true, unlockedAt: iso(today, "00:04") };
  const all = data([
    homework(yesterday, 5, { id: "late", endTime: iso(today, "15:10") }),
    homework(yesterday, 30, { id: "deleted", repeatType: "daily" }),
    homework(yesterday, 0, { id: "expired", status: "expired" }),
  ], {
    deletedTaskIds: new Set(["deleted"]),
    badges: [earned, { unlocked: false }, { unlocked: true }],
    ledger: [spent, { points: 2, createdAt: iso(yesterday, "23:59") }, { points: 0, createdAt: spent.createdAt }],
  });
  const days = reviewDays(all, yesterday, today);
  assert.equal(days.get(yesterday).work.length, 2);
  assert.equal(days.get(yesterday).completed, 0);
  assert.equal(days.get(today).completed, 1);
  assert.equal(days.get(today).minutes, 5);
  assert.deepEqual(days.get(today).ledger, [spent]);
  assert.deepEqual(days.get(today).badges, [earned]);
});

test("weekly averages compare the same elapsed weekdays; unknown days never become zero-minute days", () => {
  const tasks = [homework("2026-03-02", 20), homework("2026-03-03", 40),
    homework("2026-02-23", 10), homework("2026-02-25", 30), homework("2026-02-26", 210),
    homework("2026-03-05", 100)];
  const report = weeklyReport(data(tasks), today);
  assert.equal(report.end, today);
  assert.equal(report.now.average, 30);
  assert.equal(report.now.learned, 2);
  assert.equal(report.difference, 10);
  assert.equal(report.current.length, 3);
  assert.match(report.notes.join(" "), /数学/);
  assert.equal(weeklyReport(data(tasks), "2026-02-26").end, "2026-03-01");
  assert.equal(weeklyReport(data(tasks.slice(1)), today).difference, null);
});

test("very long and overlapping timers stay visible but do not distort averages", () => {
  const report = weeklyReport(data([
    homework("2026-03-02", 10),
    homework("2026-03-03", 221, { segments: [range("2026-03-03","14:00","17:41")] }),
    homework(today, 20, { segments: [range(today, "16:00", "16:20")] }),
    homework(today, 20, { id: "other", segments: [range(today, "16:15","16:35")] }),
  ]), today);
  assert.equal(report.flagged, 2);
  assert.equal(report.now.average, 10);
  assert.equal(report.current[2].minutes, 40);
  assert.equal(report.difference, null);
});

test("a rising score note requires three distinct days in the same subject and test type", () => {
  const score = (examDate, score, totalScore, examType = "单元测试") => ({ subject: "数学", examDate, score, totalScore, examType });
  const exams = [
    score("2026-02-01", 40, 50), score("2026-02-10", 100, 100, "期中"),
    score("2026-03-01", 90, 100), score(today, 46, 50), score(today, 96, 100), score(today, 99, 0),
    score("2026-03-05", 25, 100),
  ];
  assert.match(weeklyReport(data([], { exams }), today).notes[0], /80 → 90 → 94/);
  assert.doesNotMatch(weeklyReport(data([], { exams: exams.slice(1) }), today).notes.join(" "), /百分制/);
});
