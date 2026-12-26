import test from "node:test";
import assert from "node:assert/strict";
import { explicitMinutes, finishLabel, historicalMinutes, predictMinutes, remainingMinutes } from "../src/estimate.ts";

const draft = { category: "数学", title: "数学口算第八页", plannedMinutes: 30 };
const record = (actualMinutes, overrides = {}) => ({
  id: "task", category: "数学", title: "口算第6页", status: "completed",
  startDate: "2026-06-15", actualMinutes, ...overrides,
});

test("an explicit duration in the assignment takes precedence over history and defaults", () => {
  for (const [title, minutes] of [
    ["阅读二十分钟", 20], ["朗读半小时", 30], ["一个半小时", 90], ["1 小时 15 分钟", 75],
    ["练习 1 ２０ 分钟", 20], ["阅读 1.5 小时", 90], ["听力 1h30min", 90], ["口算 5 min", 5],
  ]) {
    assert.equal(explicitMinutes(title), minutes, title);
    assert.equal(predictMinutes({ ...draft, title }, [record(12)]), minutes, title);
  }
  for (const title of ["得分95分", "18点30分开始", "跑步800m", "12页读3遍", "练习0分钟"]) {
    assert.equal(explicitMinutes(title), undefined, title);
  }
});

test("predictions favor similar titles in the same subject and ignore outliers", () => {
  const history = [
    record(8), record(10, { title: "口算第9页订正" }), record(150),
    record(45, { title: "试卷订正" }), record(60, { category: "语文" }),
  ];
  assert.equal(predictMinutes(draft, history), 10);
  assert.equal(predictMinutes(draft, [record(8), record(9)]), 9);
});

test("only the seven most recent matching assignments are used, without mutating history", () => {
  const history = Array.from({ length: 14 }, (_, i) =>
    record(i < 7 ? 55 : 12, { endTime: new Date(2026, 5, i + 1).toISOString() }));
  const original = structuredClone(history);
  assert.equal(predictMinutes(draft, history), 12);
  assert.deepEqual(history, original);
});

test("only actual, completed individual assignments can inform future estimates", () => {
  const ignored = [
    record(90, { id: "session:today" }), record(45, { estimated: true }),
    record(38, { totalSessionId: "session:today" }),
    record(33, { segments: [{ estimated: false }, { estimated: true }] }),
    record(40, { status: "running" }), record(0), record(-20), record(NaN),
  ];
  assert.equal(predictMinutes(draft, ignored), 30);
  assert.equal(predictMinutes(draft, [record(11), ...ignored]), 11);
});

test("a subject baseline needs three examples, otherwise use the plan or 25 minutes", () => {
  const task = { ...draft, title: "订正试卷" };
  assert.equal(historicalMinutes(task, [record(6)]), undefined);
  assert.equal(historicalMinutes({ ...draft, title: "口算第5页 20分钟" }, [record(6)]), 6);
  assert.equal(predictMinutes(task, [record(6), record(8), record(10)]), 8);
  assert.equal(predictMinutes(task, [record(6)]), 30);
  assert.equal(predictMinutes({ ...task, plannedMinutes: 0 }, []), 25);
});

test("remaining time respects manual plans, deducts saved and live time and never offsets other tasks", () => {
  const now = Date.parse("2026-06-15T18:07:30");
  const tasks = [
    record(3, { status: "running", startTime: "2026-06-15T18:00:00", plannedMinutes: 20 }),
    record(4, { status: "paused", title: "阅读30分钟", plannedMinutes: 12 }),
    record(0, { status: "pending" }),
    record(25, { status: "running", plannedMinutes: 10 }),
    record(0, { status: "pending", id: "session:today" }),
    record(3, { status: "paused", estimated: true, totalSessionId: "session:today", plannedMinutes: 10 }),
    record(5, { plannedMinutes: 12 }),
  ];
  assert.equal(remainingMinutes(tasks, [record(13)], now), 10 + 8 + 13 + 7);
  assert.equal(remainingMinutes([], [], now), 0);
});

test("finish labels use local clock time and signal day changes at midnight", () => {
  const now = Date.parse("2026-12-31T23:50:00");
  assert.equal(finishLabel(5, now), "23:55");
  assert.equal(finishLabel(-20, now), "23:50");
  assert.equal(finishLabel(10, now), "明天 00:00");
  assert.equal(finishLabel(1460, now), "2 天后 00:10");
});
