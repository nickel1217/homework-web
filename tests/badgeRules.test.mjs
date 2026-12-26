import assert from "node:assert/strict";
import test from "node:test";
import { parseBackup, validateBackup } from "../src/backup.ts";
import { decodeBadgeDetails, encodeBadgeDetails } from "../src/badgeRules.ts";
import {
  awardCloudBadge, deleteCloudBadge, ensureCloudSeedData, fetchCloudData,
  getBadgeRewardPoints, getBadgeStats, refreshCloudBadges, restoreCloudBackup,
  updateCloudBadgeIfUnchanged, upsertCloudBadge,
} from "../src/supabase.ts";

const day = "2026-03-01"; // Sunday
const at = (day, time = "00:05:00") => new Date(day + "T" + time).toISOString();
const session = (startDate, actualMinutes = 1) => ({
  id: "session:" + startDate, startDate, actualMinutes, status: "completed",
});
const badge = {
  id: "one", name: "主动帮忙", icon: "Star", description: "主动收拾了玩具 🌼",
  conditionType: "manual", conditionValue: 1, unlocked: false,
};
const backup = (...badges) => ({ badges, tasks: [], exams: [], rewards: [], settings: [] });

test("learning days include saved sessions and homework, deduplicate local dates, and reset weeks on Monday", () => {
  const tasks = [
    session("2026-02-28"), session(day), session("2026-03-02"),
    { id: "one", status: "completed", startDate: day, actualMinutes: 0, totalSessionId: "session:" + day, endTime: at(day) },
    { id: "two", status: "completed", startDate: day, actualMinutes: 0, endTime: at("2026-03-03") },
    { id: "three", status: "running", startDate: "2026-03-04", startTime: at("2026-03-04") },
    { ...session("2026-03-05", 0), segments: [{ start: at("2026-03-05"), end: at("2026-03-05", "00:05:59") }] },
    { ...session("2026-03-06"), estimated: true, segments: [{ start: at("2026-03-06"), end: at("2026-03-06", "00:06:00"), estimated: true }] },
  ];
  const stats = getBadgeStats(tasks, [], [], day);
  assert.equal(stats.activeDays, 4);
  assert.equal(stats.activeStreak, 3);
  assert.equal(stats.bestWeekDays, 3);
  assert.equal(stats.completedDays, 2);
  assert.equal(stats.consecutiveDays, 1);
  assert.equal(stats.completedTasks, 2);
  assert.equal(stats.studyMinutes, 3);
  const before = getBadgeStats(tasks.slice(0, 3));
  assert.equal(before.bestWeekDays, 2);
  assert.equal(before.activeStreak, 3);
  assert.equal(before.completedDays, 0);
});

test("credit saved intervals by local day, including a resumed task created before the start date", () => {
  const task = {
    ...session("2026-02-21"), status: "running", startTime: at("2026-03-03"),
    segments: [
      { start: at(day), end: at(day, "00:05:30") },
      { start: at(day, "00:10:30"), end: at(day, "00:11:00") },
    ],
  };
  assert.equal(getBadgeStats([task], [], [], day).activeDays, 1);
  assert.equal(getBadgeStats([task], [], [], "2026-03-02").activeDays, 0);
  assert.equal(getBadgeStats([{ ...task, status: "paused", startTime: undefined }]).activeDays, 1);
});

test("exam milestones do not round up a near miss, old rewards are unchanged, and 0 points is intentional", () => {
  const exams = [71.99, 72, 75.99, 76].map(score => ({ score, totalScore: 80, examDate: day }));
  const stats = getBadgeStats([], exams);
  assert.equal(stats.examsAbove90, 3);
  assert.equal(stats.examsAbove95, 1);
  assert.equal(getBadgeRewardPoints({ conditionType: "studyMinutes", conditionValue: 60 }), 3);
  assert.equal(getBadgeRewardPoints({ conditionType: "activeDays", conditionValue: 3 }), 6);
  for (const rewardPoints of [0, 1, 999]) assert.equal(getBadgeRewardPoints({ ...badge, rewardPoints }), rewardPoints);
});

test("description metadata and backups round-trip legacy, custom and interrupted awards", () => {
  const legacy = { ...badge, conditionType: "completedDays", conditionValue: 6 };
  assert.equal(encodeBadgeDetails(legacy), badge.description);
  const marker = "@homework/badge:v1:";
  for (const details of [
    { description: "普通" }, { description: marker + '{"description":"hello","rewardPoints":9}' },
    { description: "🌟", rewardPoints: 0 }, { description: "", rewardPoints: 999, awardingAt: at(day) },
  ]) assert.deepEqual(decodeBadgeDetails(encodeBadgeDetails(details)), details);
  for (const text of [marker + "bad", marker + '{"description":"","awardingAt":"bad"}']) {
    assert.equal(decodeBadgeDetails(text).description, text);
  }
  const valid = backup(legacy, { ...badge, id: "manual", rewardPoints: 0 },
    { ...badge, id: "week", conditionType: "bestWeekDays", conditionValue: 7, rewardPoints: 5, awardingAt: at(day) });
  assert.deepEqual(parseBackup(JSON.stringify(valid)), valid);
  for (const change of [
    { rewardPoints: -1 }, { rewardPoints: 1000 }, { rewardPoints: 1.5 }, { conditionValue: 2 },
    { conditionType: "bestWeekDays", conditionValue: 8 }, { awardingAt: "invalid" },
    { awardingAt: at(day), unlockedAt: at(day) }, { awardingAt: at(day), unlocked: true },
  ]) assert.throws(() => validateBackup(backup({ ...badge, ...change })), /成就/);
});

// Exercise conditional writes against a local table, including concurrent
// callers, without making any network requests.
function mockFamily(t) {
  const db = { family_badges: [], family_ledger: [] };
  const state = { db, failNext: "" };
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    const table = url.pathname.split("/").at(-1);
    const records = db[table] ??= [];
    const body = init.body && JSON.parse(init.body);
    const matches = records.filter(record => [...url.searchParams].every(([key, value]) => {
      if (value === "is.null") return record[key] == null;
      if (value.startsWith("eq.")) return String(record[key]) === value.slice(3);
      return true;
    }));
    if (init.method === "GET") {
      return Response.json(matches, { headers: { "content-range": matches.length ? "0-" + (matches.length - 1) + "/" + matches.length : "*/0" } });
    }
    if ((state.failNext === "ledger" && table === "family_ledger") || (state.failNext === "finish" && body?.unlocked)) {
      state.failNext = "";
      return Response.json({ message: "interrupted" }, { status: 400 });
    }
    if (init.method === "POST") {
      const ignore = new Headers(init.headers).get("prefer").includes("resolution=ignore-duplicates");
      for (const row of body) {
        const prior = records.find(r => r.id === row.id);
        if (!prior) records.push(row);
        else if (!ignore) Object.assign(prior, row);
      }
      return new Response(null, { status: 204 });
    }
    if (init.method === "PATCH") matches.forEach(record => Object.assign(record, body));
    if (init.method === "DELETE") db[table] = records.filter(row => !matches.includes(row));
    return Response.json(matches.map(({ id }) => ({ id })));
  });
  return state;
}

test("manual badges require an explicit award, reject stale writes, and credit concurrent taps once", async t => {
  const { db } = mockFamily(t);
  await upsertCloudBadge("demo", badge);
  assert.equal(await refreshCloudBadges("demo", [session(day)], [badge]), false);
  const edited = { ...badge, rewardPoints: 12 };
  assert.equal(await updateCloudBadgeIfUnchanged("demo", badge, edited), true);
  assert.equal(await awardCloudBadge("demo", badge), false);
  assert.equal(await deleteCloudBadge("demo", badge.id, badge), false);
  assert.equal(db.family_ledger.length, 0);
  const results = await Promise.all([awardCloudBadge("demo", edited), awardCloudBadge("demo", edited)]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(await deleteCloudBadge("demo", edited.id, edited), false);
  assert.equal(await updateCloudBadgeIfUnchanged("demo", edited, badge), false);
  assert.equal(await awardCloudBadge("demo", edited), false);
  const oldReward = { id: "badge-reward:demo:one", type: "earn", points: 100, reason: "旧数据", createdAt: at(day) };
  await restoreCloudBackup("demo", { ...backup(badge), ledger: [oldReward] }, "merge");
  const cloud = await fetchCloudData("demo");
  assert.equal(cloud.badges[0].unlocked, true);
  assert.equal(cloud.badges[0].rewardPoints, 12);
  assert.equal(cloud.badges[0].awardingAt, undefined);
  assert.deepEqual(cloud.ledger.map(row => row.points), [12]);
});

test("honor-only awards never write a ledger row, and a legacy unlock timestamp blocks all stale awards", async t => {
  const { db } = mockFamily(t);
  const auto = { ...badge, conditionType: "activeDays", rewardPoints: 0 };
  await upsertCloudBadge("demo", auto);
  assert.equal(await awardCloudBadge("demo", auto), false);
  db.family_badges[0].unlocked_at = at(day);
  const { badges } = await fetchCloudData("demo");
  assert.equal(badges[0].unlocked, true);
  assert.equal(await refreshCloudBadges("demo", [session(day)], badges), false);
  assert.equal(await deleteCloudBadge("demo", auto.id, auto), false);
  assert.equal(await updateCloudBadgeIfUnchanged("demo", auto, badge), false);
  await refreshCloudBadges("demo", [session(day)], [auto]);
  assert.equal(db.family_badges[0].unlocked, false);
  db.family_badges[0].unlocked_at = null;
  assert.equal(await refreshCloudBadges("demo", [session(day)], [auto]), true);
  assert.equal(db.family_badges[0].unlocked, true);
  assert.equal(db.family_ledger.length, 0);
});

for (const failNext of ["ledger", "finish"]) {
  test("recover after an interrupted " + failNext + " write, including a backup while pending", async t => {
    const state = mockFamily(t);
    const rule = { ...badge, rewardPoints: 15 };
    await upsertCloudBadge("demo", rule);
    state.failNext = failNext;
    await assert.rejects(awardCloudBadge("demo", rule));
    const snapshot = parseBackup(JSON.stringify(await fetchCloudData("demo")));
    const pending = snapshot.badges[0];
    assert.equal(pending.unlocked, false);
    assert.ok(Date.parse(pending.awardingAt));
    assert.equal(snapshot.ledger.length, failNext === "finish" ? 1 : 0);
    assert.equal(await updateCloudBadgeIfUnchanged("demo", rule, badge), false);
    assert.equal(await deleteCloudBadge("demo", rule.id, rule), false);
    const family = failNext === "finish" ? "transfer" : "demo";
    await restoreCloudBackup(family, snapshot, "overwrite");
    assert.equal(await refreshCloudBadges(family, [], snapshot.badges), true);
    const restored = await fetchCloudData(family);
    assert.equal(restored.badges[0].unlockedAt, pending.awardingAt);
    assert.equal(restored.badges[0].awardingAt, undefined);
    assert.equal(restored.badges[0].description, badge.description);
    assert.equal(await refreshCloudBadges(family, [], restored.badges), false);
    assert.equal(restored.ledger[0].id, "badge-reward:" + family + ":one");
    assert.deepEqual(restored.ledger.map(row => row.points), [15]);
  });
}

test("only new families get default learning-day goals", async t => {
  const { db } = mockFamily(t);
  const data = { ...backup(), subjects: [{}], rewards: [{}], settings: [{}] };
  assert.equal(await ensureCloudSeedData("demo", data), false);
  assert.equal(db.family_badges.length, 0);
  assert.equal(await ensureCloudSeedData("demo", { ...data, settings: [] }), true);
  assert.ok(db.family_badges.some(row => row.condition_type === "activeDays"));
});
