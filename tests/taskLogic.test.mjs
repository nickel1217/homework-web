import test from "node:test";
import assert from "node:assert/strict";
import { completionPoints, elapsedSeconds, formatClock, getTaskElapsedMinutes, toEditableTaskPatch } from "../src/taskLogic.ts";

const task = {
  id: "test", status: "running", startDate: "2026-06-30", startTime: "2026-06-30T23:56:35",
  actualMinutes: 2, plannedMinutes: 14, title: "阅读", repeatType: "none",
  autoComplete: true, rewardPoints: 7, overduePoints: -1, penaltyPoints: 2,
};

test("the live clock ticks in seconds; only whole minutes are persisted", () => {
  const now = Date.parse("2026-06-30T23:59:15");
  assert.equal(elapsedSeconds(task, now), 280);
  assert.equal(formatClock(elapsedSeconds(task, now)), "04:40");
  assert.equal(formatClock(3700), "01:01:40");
  assert.equal(getTaskElapsedMinutes(task, now), 4);
  assert.equal(elapsedSeconds({ ...task, status: "paused" }, now), 120);
});

test("an overnight task freezes at local midnight even when the tab is asleep", () => {
  const now = Date.parse("2026-07-01T08:46:00");
  assert.equal(elapsedSeconds(task, now), 325);
  assert.equal(getTaskElapsedMinutes(task, now), 5);
  assert.equal(elapsedSeconds({ ...task, startTime: "invalid" }, now), 120);
  assert.equal(elapsedSeconds(task, 0), 120);
});

test("paused segments retain sub-minute time across resumes without duplicating stored minutes", () => {
  const segments = [
    { start: "2026-06-30T18:00:00.000", end: "2026-06-30T18:00:40.750" },
    { start: "2026-06-30T18:30:00.000", end: "2026-06-30T18:30:30.750" },
  ];
  const saved = { ...task, segments, status: "paused", actualMinutes: 1 };
  assert.equal(elapsedSeconds(saved), 71);
  assert.equal(elapsedSeconds({ ...saved, actualMinutes: 0 }), 71);
  assert.equal(elapsedSeconds({ ...saved, actualMinutes: 9 }), 8 * 60 + 71);
  const live = { ...saved, status: "running", startTime: "2026-06-30T19:00:00" };
  const now = Date.parse("2026-06-30T19:00:48.500");
  assert.equal(elapsedSeconds(live, now), 120);
  assert.equal(getTaskElapsedMinutes(live, now), 2);
});

test("the preview and award use the deadline of the individual occurrence", () => {
  const spanning = { ...task, endDate: "2026-07-05" };
  assert.equal(completionPoints(spanning, "2026-07-05"), 7);
  assert.equal(completionPoints(spanning, "2026-07-06"), -1);
  assert.equal(completionPoints({ ...spanning, repeatType: "weekly" }, "2026-07-01"), -1);
  assert.equal(completionPoints({ ...task, autoComplete: false }, "2026-06-30"), 0);
});

test("editing a task cannot revive an old timer or erase saved daily plans", () => {
  const patch = toEditableTaskPatch({ ...task, dailyPlans: {}, endTime: "old", repeatDays: [4] });
  for (const key of ["status", "startTime", "endTime", "actualMinutes", "dailyPlans", "id", "createdAt"]) {
    assert.equal(Object.hasOwn(patch, key), false);
  }
  assert.equal(patch.title, task.title);
  assert.equal(patch.endDate, null);
  assert.equal(patch.repeatDays, null);
  assert.deepEqual(toEditableTaskPatch({ ...task, repeatType: "weekly", repeatDays: [0, 6] }).repeatDays, [0, 6]);
});
