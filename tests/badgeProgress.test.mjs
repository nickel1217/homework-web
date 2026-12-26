import test from "node:test";
import assert from "node:assert/strict";
import {
  badgeCategory, badgeProgress, badgeValue, levelGoal, nextKey, periodStart, seriesAwards, validBadge,
} from "../src/badgeRules.ts";
import { badgeCollection, showcaseBadges } from "../src/badgeCollection.ts";
import { blankBadge } from "../src/badgeCatalog.ts";

const monday = "2026-03-02", sunday = "2026-03-08", nextMonday = "2026-03-09";
const at = (day, time = "12:00") => new Date(day + "T" + time).toISOString();
const now = at(sunday);
const rule = (conditionType, options) => ({
  ...blankBadge, id: conditionType, name: conditionType, conditionType, ...options,
});
const weekly = rule("activeDays", { period: "weekly", conditionValue: 2 });
const levels = [
  { name: "小苗", target: 1, points: 0 },
  { name: "幼树", target: 3, points: 5 },
  { name: "大树", target: 5, points: 10 },
];
const series = rule("subject:阅读", { rewardPoints: 0, levels });
const session = (startDate, actualMinutes) => ({
  id: "session:" + startDate, startDate, actualMinutes, status: "completed",
});

test("calendar resets use local date labels across months, years, leap days and DST", () => {
  assert.equal(periodStart("daily", "2024-02-29"), "2024-02-29");
  assert.equal(periodStart("monthly", "2024-02-29"), "2024-02-01");
  assert.equal(periodStart("weekly", "2026-01-01"), "2025-12-29");
  assert.equal(periodStart("weekly", sunday), monday);
  assert.equal(periodStart("weekly", nextMonday), nextMonday);
  assert.equal(periodStart("monthly", nextMonday), "2026-03-01");
});

test("day, week and month goals stay separate and honor a later family start date", () => {
  const days = ["2026-02-28", "2026-03-01", monday, sunday, nextMonday];
  const tasks = days.map((day, i) => session(day, 2 ** i));
  const exams = days.map(examDate => ({ examDate, score: 45, totalScore: 50 }));
  const ledger = days.map((d, i) => ({ createdAt: at(d, "00:01"), type: "earn", points: 2 ** i }));
  const goals = ["daily", "weekly", "monthly"].flatMap(period =>
    ["activeDays", "studyMinutes", "examsAbove90", "pointsEarned"].map(type => rule(type, {period})));
  const progress = badgeProgress(tasks, exams, ledger, goals, undefined, sunday);
  const expected = [1, 8, 1, 8, 2, 12, 2, 12, 3, 14, 3, 14];
  assert.deepEqual(goals.map(progress.getValue), expected);
  assert.deepEqual(goals.map(b => badgeValue(b, progress.stats)), expected);
  const recent = badgeProgress(tasks, exams, ledger, goals, sunday, sunday);
  assert.deepEqual(goals.map(recent.getValue), [1, 8, 1, 8, 1, 8, 1, 8, 1, 8, 1, 8]);
});

test("future records do not unlock lifetime achievements and a future family start cannot give negative minutes", () => {
  const tasks = [
    { id: "future", startDate: nextMonday, status: "completed", actualMinutes: 20 },
    { id: "later", startDate: sunday, status: "completed", endTime: at(nextMonday, "11:30"), actualMinutes: 10,
      segments: [{ start: at(nextMonday, "11:20"), end: at(nextMonday, "11:30") }] },
  ];
  const exams = [{ examDate: nextMonday, score: 100, totalScore: 100 }];
  const {stats} = badgeProgress(tasks, exams, [], [], undefined, sunday);
  for (const key of ["activeDays", "completedTasks", "studyMinutes", "perfectDays", "examsAbove90", "fullScores"]) {
    assert.equal(stats[key], 0, key);
  }
  const daily = rule("studyMinutes", { period: "daily" });
  assert.equal(badgeProgress(tasks, exams, [], [daily], "2026-03-10", sunday).getValue(daily), 0);
});

test("a multi-day task counts by completion and only saved minutes in scope count, even across midnight", () => {
  const tasks = [
    { id: "reading", startDate: monday, status: "completed", category: "阅读", endTime: at(sunday, "17:16"),
      actualMinutes: 66, segments: [
        { start: at(monday, "12:00"), end: at(monday, "12:50") },
        { start: at(sunday, "17:00"), end: at(sunday, "17:16") },
      ] },
    { ...session("2026-03-07", 5), status: "running", startTime: at(sunday, "18:00"),
      segments: [{ start: at("2026-03-07", "23:58:30"), end: at(sunday, "00:03:30") }] },
  ];
  const daily = type => rule(type, { period: "daily" });
  const progress = badgeProgress(tasks, [], [], [], undefined, sunday);
  const value = type => progress.getValue(daily(type));
  assert.equal(value("studyMinutes"), 20); // 16 + 4 whole minutes reached since midnight
  assert.equal(value("focusSessions"), 1);
  assert.equal(value("activeDays"), 1);
  assert.equal(value("completedTasks"), 1);
  assert.equal(value("subject:阅读"), 1);
  assert.equal(value("perfectDays"), 0); // nothing was assigned on Sunday
  assert.equal(value("earlyFinishes"), 0);
  assert.equal(progress.getValue(rule("studyMinutes", {period: "weekly"})), 71);
});

test("a custom time and score threshold never borrow the cached result of a different goal", () => {
  const days = ["2026-03-01", monday, sunday];
  const tasks = days.map((d, i) => ({ ...session(d, 20), segments: [
    { start: at(d, ["16:00", "17:30", "18:00"][i]), end: at(d, ["16:20", "17:50", "18:20"][i]) },
  ] }));
  const exams = days.map((examDate, i) => ({ examDate, subject: "语文", score: [90, 86, 95][i], totalScore: 100 }));
  const goals = [
    rule("earlyStarts"), rule("earlyStarts", {earlyTime: "17:30"}),
    rule("earlyStarts", {period: "weekly", earlyTime: "17:30"}),
    rule("stableScores"), rule("stableScores", {scoreThreshold: 90}),
    rule("stableScores", {period: "weekly", scoreThreshold: 85}),
  ];
  const progress = badgeProgress(tasks, exams, [], goals, undefined, sunday);
  assert.deepEqual(goals.map(b => badgeValue(b, progress.stats)), [2, 1, 0, 3, 1, 2]);
  // A draft in the editor may not yet have a materialized stats entry.
  assert.equal(progress.getValue(rule("earlyStarts", {period: "weekly", earlyTime: "18:01"})), 2);
  assert.equal(progress.getValue(rule("stableScores", {scoreThreshold: 96})), 0);
});

test("manual repeat awards wait for a parent, pause, and resume the exact pending period", () => {
  const manual = rule("manual", {period: "weekly"});
  assert.equal(nextKey(manual, sunday, 999), undefined);
  assert.equal(nextKey(manual, sunday, 0, true), monday);
  const done = { ...manual, lastAward: monday };
  assert.equal(nextKey(done, sunday, 0, true), undefined);
  assert.equal(nextKey(done, "2026-03-01", 0, true), undefined);
  assert.equal(nextKey(done, nextMonday, 0, true), nextMonday);
  assert.equal(nextKey({ ...done, paused: true }, nextMonday, 0, true), undefined);
  assert.equal(nextKey({ ...manual, pendingKey: monday, awardingAt: now }, nextMonday, 0), monday);
  assert.equal(nextKey(weekly, sunday, 1), undefined);
  assert.equal(nextKey(weekly, sunday, 2), monday);
});

test("levels award all newly passed steps, never re-open after a lower score, and preserve zero points", () => {
  assert.equal(nextKey(series, sunday, 0), undefined);
  assert.equal(nextKey(series, sunday, 3), "2");
  assert.equal(nextKey({ ...series, lastAward: "2" }, sunday, 1), undefined);
  assert.equal(nextKey({ ...series, lastAward: "2" }, sunday, 20), "3");
  assert.equal(nextKey({ ...series, lastAward: "3" }, sunday, 99), undefined);
  assert.equal(levelGoal(series, 2).conditionValue, 3);
  const awards = seriesAwards(series, "3", now);
  assert.deepEqual(awards.map(b => [b.level, b.conditionValue, b.rewardPoints]), [[1, 1, 0], [2, 3, 5], [3, 5, 10]]);
  assert.ok(awards.every(b => validBadge(b) && b.unlocked && b.unlockedAt === now && b.seriesId === series.id));
  assert.equal(new Set(awards.map(b => b.id)).size, 3);
  assert.deepEqual(seriesAwards({ ...series, lastAward: "1" }, "3", now), awards.slice(1));
  assert.ok(awards.every(b => !nextKey(b, sunday, 100)));
  assert.equal(series.lastAward, undefined);
});

test("reject unreachable targets, mixed modes, duplicate levels and inconsistent cursors", () => {
  const pending = { ...weekly, awardingAt: now, pendingKey: monday };
  assert.ok(validBadge(pending));
  for (const badge of [
    rule("activeDays", {period: "daily", conditionValue: 2}),
    rule("activeStreak", {period: "monthly", conditionValue: 32}),
    rule("subjectsImproved", {conditionValue: 4}),
    rule("risingStreak", {period: "weekly", conditionValue: 7}),
    rule("currentPoints", {period: "daily"}),
    rule("collectedBadges", {period: "monthly"}),
    { ...series, period: "monthly" }, { ...series, levels: [levels[0], levels[0]] },
    { ...series, rewardPoints: 1 }, { ...series, lastAward: "4" },
    { ...series, lastAward: "2", pendingKey: "1", awardingAt: now },
    { ...pending, paused: true }, { ...pending, lastAward: monday },
    { ...pending, pendingKey: sunday }, { ...pending, period: "monthly" },
    { ...pending, awardingAt: undefined }, { ...pending, pendingKey: undefined },
  ]) assert.equal(validBadge(badge), false, JSON.stringify(badge));
});

test("collection milestones require real goals, count a series once and ignore hidden and paused requirements", () => {
  const surprise = rule("allBasic", {category: "隐藏成就"});
  const collector = rule("collectedBadges");
  const extras = [surprise, collector, { ...weekly, paused: true }, rule("fullScores", {category: "隐藏成就"})];
  const progress = badges => badgeProgress([], [], [], badges, undefined, sunday).stats;
  assert.equal(progress(extras).allBasic, 0);
  const awards = seriesAwards(series, "2", now);
  const list = [...extras, ...awards, { ...series, lastAward: "2" }];
  assert.equal(progress(list).collectedBadges, 1);
  assert.equal(progress(list).allBasic, 1);
  assert.equal(progress([...list, rule("manual")]).allBasic, 0);
  const earned = rule("manual", {unlocked: true});
  assert.equal(progress([...list, earned]).allBasic, 1);
  assert.equal(progress([...list, earned]).collectedBadges, 2);
});

test("the wall keeps a single card per series while retaining award history and the next visible goal", () => {
  const awards = seriesAwards(series, "2", now);
  const weeklyAward = seriesAwards(weekly, monday, now)[0];
  const list = [{ ...series, lastAward: "2" }, ...awards, { ...weekly, lastAward: monday }, weeklyAward];
  const wall = badgeCollection(list, {}, sunday, weekly.id, false);
  assert.equal(wall.total, 2);
  assert.equal(wall.all.length, 2);
  assert.equal(wall.earned.length, 2);
  assert.deepEqual(wall.history.get(series.id), [awards[1], awards[0]]);
  assert.equal(wall.targets.length, 1);
  assert.equal(wall.featured.level, 3);
  assert.equal(wall.featured.rewardPoints, 10);
  const reset = badgeCollection(list, {}, nextMonday, weekly.id, false);
  assert.equal(reset.featured, list[3]);
  assert.equal(reset.targets.length, 2);
  assert.equal(reset.earned.length, 2);
  assert.equal(reset.total, 2);
  const complete = badgeCollection([{ ...series, lastAward: "3" }, ...seriesAwards(series, "3", now)], {}, sunday, "", false);
  assert.equal(complete.targets.length, 0);
  assert.equal(complete.featured.level, 3);
});

test("legacy category defaults, paused visibility, mystery count and showcase eligibility", () => {
  assert.equal(badgeCategory(rule("manual")), "自主能力");
  assert.equal(badgeCategory(rule("activeDays")), "学习习惯");
  assert.equal(badgeCategory(rule("examsAbove95")), "学习进步");
  assert.equal(badgeCategory(series), "学科成就");
  const surprise = rule("fullScores", {category: "隐藏成就"});
  const list = [surprise, { ...weekly, paused: true }];
  const child = badgeCollection(list, {}, sunday, surprise.id, false);
  assert.equal(child.mysteryCount, 1);
  assert.equal(child.featured, undefined);
  assert.ok(!child.targets.includes(list[1]));
  assert.ok(badgeCollection(list, {}, sunday, "", true).targets.includes(list[1]));
  assert.equal(validBadge({ ...surprise, showcaseAt: now }), false);
  const earned = [surprise, ...seriesAwards(series, "3", now)].map((b, i) => ({
    ...b, unlocked: true, showcaseAt: at(sunday, "12:0" + i),
  }));
  assert.ok(earned.every(validBadge));
  assert.deepEqual(showcaseBadges([earned[0], list[1], { ...surprise, showcaseAt: now }]), [earned[0]]);
  assert.deepEqual(showcaseBadges(earned), [earned[3], earned[2], earned[1]]);
});
