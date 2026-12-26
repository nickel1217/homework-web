import test from "node:test";
import assert from "node:assert/strict";
import { badgeView, badgeTemplates, badgeConditions, badgeIcons, blankBadge, nextChallenge, orderBadges } from "../src/badgeCatalog.ts";
import { badgeCategory, badgeConditions as rules, decodeBadgeDetails, encodeBadgeDetails, validBadge } from "../src/badgeRules.ts";

const days = { ...blankBadge, id: "days", name: "好习惯", conditionValue: 3 };
const minutes = { ...days, id: "mins", conditionType: "studyMinutes", conditionValue: 60 };
const manual = { ...days, id: "manual", conditionType: "manual", conditionValue: 1 };
const stats = { activeDays: 1, studyMinutes: 58 };

test("templates, labels and editor controls match the supported cloud rules", () => {
  assert.deepEqual(badgeConditions.map(c => c.value).sort(), [...rules].sort());
  assert.equal(new Set(badgeTemplates.map(b => b.name)).size, badgeTemplates.length);
  assert.equal(new Set(badgeIcons.map(i => i.name)).size, badgeIcons.length);
  for (const badge of badgeTemplates) {
    assert.ok(validBadge(badge), badge.name);
    assert.ok(badgeIcons.some(icon => icon.name === badge.icon), badge.name);
    assert.equal(badge.unlocked, false);
    assert.equal(badge.id, "");
    const { id, name, icon, conditionType, conditionValue, unlocked, ...details } = badge;
    assert.deepEqual(decodeBadgeDetails(encodeBadgeDetails(badge)), details, name);
  }
});

test("starter library covers all subject journeys, growth levels, initiative, surprises and periods", () => {
  const group = category => badgeTemplates.filter(b => badgeCategory(b) === category);
  const subjects = group("学科成就");
  assert.deepEqual(subjects.map(b => b.conditionType), ["语文","数学","英语","科学","阅读"].map(s => "subject:" + s));
  for (const journey of subjects) assert.deepEqual(journey.levels.map(l => l.target), [10,30,100]);
  const habit = badgeTemplates.find(b => b.name === "坚持学习");
  assert.deepEqual(habit.levels.map(l => l.target), [3,7,15,30,60,100,365]);
  assert.deepEqual(habit.levels.map(l => l.points), [5,10,20,35,50,100,300]);
  assert.deepEqual(group("隐藏成就").map(b => b.name),
    ["神秘彩蛋","记忆大师","龟兔赛跑","百分收藏家","成长周年纪念","星球收藏家","传奇冒险家"]);
  for (const name of ["独立小勇士","一拍搞定","错题小侦探","思考小达人","今天我当老师","书写小明星","诚实小卫士","主动探索者"]) {
    assert.ok(group("自主能力").some(b => b.conditionType === "manual" && b.name === name));
  }
  assert.deepEqual(new Set(badgeTemplates.filter(b => b.period).map(b => b.period)), new Set(["daily","weekly","monthly"]));
});

test("secret and paused challenges stay out of the recommended goal; existing awards can still be featured", () => {
  const surprise = { ...days, category: "隐藏成就" };
  const paused = { ...minutes, paused: true };
  assert.equal(orderBadges([surprise, paused], stats, surprise.id).featured, undefined);
  assert.equal(orderBadges([surprise, paused, manual], stats, surprise.id).featured, manual);
  const prize = { ...surprise, unlocked: true };
  assert.equal(orderBadges([prize, paused], stats).featured, prize);
  for (const props of [{ period: "weekly" }, { levels: [] }, { seriesId: "past" }, { category: "隐藏成就" }]) {
    assert.equal(nextChallenge({ ...days, unlocked: true, ...props }, stats, []), undefined);
  }
});

test("goal labels reflect configured times, thresholds, subject progress and period", () => {
  assert.match(badgeView({ ...days, earlyTime: "17:35", conditionType: "earlyStarts" }, {}).goal, /17:35/);
  assert.match(badgeView({ ...days, scoreThreshold: 79, conditionType: "stableScores" }, {}).goal, /79 分/);
  assert.match(badgeView({ ...days, period: "weekly" }, {}).goal, /每周/);
  assert.equal(badgeView({ ...days, conditionType: "subject:数学" }, { "subject:数学": 2 }).tip, "再完成 1 项数学作业");
  assert.equal(badgeView({ ...days, unlocked: true }, {}).counter, "3 / 3 天");
});

test("home shows the nearest goal unless a child chooses another; earned pins retire", () => {
  const list = [manual, days, minutes];
  assert.equal(orderBadges(list, stats).featured, minutes);
  assert.equal(orderBadges(list, stats, "manual").featured, manual);
  assert.equal(orderBadges(list, stats, "days").featured, days);
  const earned = { ...days, unlocked: true, unlockedAt: "2026-02-02" };
  assert.equal(orderBadges([minutes, earned], stats, "days").featured, minutes);
  const older = { ...minutes, unlocked: true, unlockedAt: "2026-01-01" };
  assert.equal(orderBadges([older, earned], stats).featured, earned);
  assert.equal(orderBadges([], stats).featured, undefined);
  const levels = [1, 2, 3].map(level => ({ ...earned, level, seriesId: "habit", id: "habit~level-" + level }));
  assert.equal(orderBadges(levels, stats).featured, levels[2]);
});

test("progress explains remaining effort, records and pending awards", () => {
  assert.equal(badgeView(minutes, stats).tip, "再学 2 分钟");
  assert.equal(badgeView(days, stats).tip, "再学习 2 天");
  assert.equal(badgeView(manual, stats).tip, "由家长颁发");
  assert.equal(badgeView({ ...days, conditionType: "activeStreak" }, { activeStreak: 2 }).counter, "最好 2 / 3 天");
  assert.equal(badgeView({ ...manual, awardingAt: "2026-02-02" }, stats).tip, "正在颁发");
  assert.equal(badgeView(days, { activeDays: 6 }).ratio, 1);
});

test("advancing a challenge keeps the original and avoids existing targets", () => {
  const earned = { ...days, unlocked: true, unlockedAt: "2026-03-01", rewardPoints: 0 };
  const next = nextChallenge(earned, { activeDays: 5 }, [earned, { ...days, conditionValue: 7 }]);
  assert.equal(next.conditionValue, 10);
  assert.equal(next.rewardPoints, 0);
  assert.equal(next.id, "");
  assert.equal(next.unlocked, false);
  assert.equal(next.unlockedAt, undefined);
  assert.equal(earned.conditionValue, 3);
  assert.equal(nextChallenge({ ...earned, conditionType: "bestWeekDays", conditionValue: 7 }, {}, []), undefined);
  assert.equal(nextChallenge({ ...manual, unlocked: true }, {}, []), undefined);
});
