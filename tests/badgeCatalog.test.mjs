import test from "node:test";
import assert from "node:assert/strict";
import { badgeView, badgeTemplates, badgeConditions, badgeIcons, blankBadge, nextChallenge, orderBadges } from "../src/badgeCatalog.ts";
import { badgeConditions as rules, validBadgeTarget } from "../src/badgeRules.ts";

const days = { ...blankBadge, id: "days", name: "好习惯", conditionValue: 3 };
const minutes = { ...days, id: "mins", conditionType: "studyMinutes", conditionValue: 60 };
const manual = { ...days, id: "manual", conditionType: "manual", conditionValue: 1 };
const stats = { activeDays: 1, studyMinutes: 58 };

test("templates, labels and editor controls match the supported cloud rules", () => {
  assert.deepEqual(badgeConditions.map(c => c.value).sort(), [...rules].sort());
  for (const badge of badgeTemplates) {
    assert.ok(validBadgeTarget(badge.conditionType, badge.conditionValue));
    assert.ok(badgeIcons.some(icon => icon.name === badge.icon));
  }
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
