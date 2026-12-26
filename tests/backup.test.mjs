import assert from "node:assert/strict";
import test from "node:test";
import { parseBackup, validateBackup } from "../src/backup.ts";
import { restoreCloudBackup } from "../src/supabase.ts";

const createdAt = "2026-02-28T10:30:00.000Z";
const empty = { tasks: [], exams: [], badges: [], rewards: [], settings: [] };
const task = {
  id: "a", category: "英语", title: "读课文 📖", status: "paused", repeatType: "weekly", repeatDays: [0, 4],
  startDate: "2026-02-23", dailyPlans: { "2026-02-27": 25 }, actualMinutes: 0, createdAt,
  autoComplete: true, rewardPoints: 1, penaltyPoints: 1, overduePoints: -1,
};
const backup = {
  tasks: [task],
  exams: [{ id: "e", subject: "数学", examName: "期中", score: 88.5, totalScore: 100, examDate: "2026-02-23" }],
  badges: [{
    id: "b", name: "进步", description: "", icon: "Star", unlocked: false,
    conditionType: "completedTasks", conditionValue: 3,
  }],
  rewards: [{ id: "r", title: "郊游", pointsCost: 5, enabled: true }],
  settings: [{ id: "default", childName: "小朋友" }],
  subjects: [{ id: "math", name: "数学", color: "#2563eb", showOnHome: true, sortOrder: 1 }],
  ledger: [{ id: "l", type: "spend", points: -5, reason: "郊游", createdAt }],
  exportedAt: createdAt,
};

test("accepts a current backup with multilingual text, a BOM, fractional scores and negative points", () => {
  assert.deepEqual(parseBackup("\uFEFF" + JSON.stringify(backup)), backup);
});

test("rejects unrelated JSON, missing required collections and empty backups", () => {
  assert.throws(() => parseBackup("{"), /JSON/);
  for (const source of [null, [], {}, { ...backup, settings: undefined }, empty, { ...empty, settings: backup.settings }]) {
    assert.throws(() => parseBackup(JSON.stringify(source)), /备份/);
  }
});

test("validates every collection and rejects duplicate keys, invalid dates and malformed nested values", () => {
  for (const [table, change] of [
    ["tasks", { status: "invalid" }], ["tasks", { status: "running" }], ["tasks", { repeatDays: [7] }],
    ["tasks", { createdAt: "2026-02-29T08:30:00Z" }], ["tasks", { startDate: "2026-04-31" }],
    ["tasks", { dailyPlans: { "2026-02-29": 1 } }], ["tasks", { dailyPlans: { "2026-02-28": -1 } }],
    ["tasks", { title: "a\0b" }], ["exams", { score: Infinity }], ["exams", { totalScore: 0 }],
    ["badges", { conditionValue: "5" }], ["rewards", { enabled: 1 }],
    ["settings", { badgeStartDate: "not-a-date" }], ["subjects", { color: [] }],
    ["ledger", { points: 2147483648 }], ["ledger", { points: 0.5 }], ["ledger", { id: " " }],
  ]) {
    const rows = [{ ...backup[table][0], ...change }];
    assert.throws(() => validateBackup({ ...backup, [table]: rows }), /第 1 条/);
  }
  assert.throws(() => validateBackup({ ...backup, ledger: null }), /积分流水/);
  assert.throws(() => validateBackup({ ...backup, tasks: [task, task] }), /ID 重复/);
  assert.throws(() => validateBackup({ ...backup, subjects: [...backup.subjects, { ...backup.subjects[0], id: "other" }] }), /名称重复/);
});

function mockCloud(t) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ method: init.method, table: new URL(url).pathname.split("/").at(-1), rows: init.body && JSON.parse(init.body) });
    return new Response(null, { status: 204 });
  });
  return calls;
}

test("neither import mode sends any request if even the last record fails validation", async (t) => {
  const calls = mockCloud(t);
  for (const mode of ["overwrite", "merge"]) {
    await assert.rejects(restoreCloudBackup("demo", {}, mode), /备份/);
    await assert.rejects(restoreCloudBackup("demo", { ...backup, ledger: [...backup.ledger, null] }, mode), /第 2 条/);
  }
  assert.equal(calls.length, 0);
});

test("legacy imports supply non-null exam defaults and never erase omitted tables", async (t) => {
  const calls = mockCloud(t);
  const legacy = {
    ...empty, tasks: [{ ...task, startTime: "" }], exams: backup.exams, settings: backup.settings,
    rewards: [{ ...backup.rewards[0], description: null, icon: null }],
  };
  const parsed = parseBackup(JSON.stringify(legacy));
  assert.deepEqual(parsed.rewards, backup.rewards);
  await restoreCloudBackup("demo", parsed, "overwrite");
  assert.ok(!calls.some(({ table }) => ["family_subjects", "family_ledger"].includes(table)));
  const post = (name) => calls.find(({ method, table }) => method === "POST" && table === name).rows[0];
  assert.equal(post("family_exams").exam_type, "单元测试");
  assert.equal(post("family_exams").reward_points, 0);
  assert.equal(post("family_task_daily_plans").planned_minutes, 25);
  assert.equal(post("family_tasks").family_code, "demo");
});

test("merge never deletes; explicit empty collections are cleared on overwrite", async (t) => {
  const calls = mockCloud(t);
  await restoreCloudBackup("demo", backup, "merge");
  assert.ok(calls.every(({ method }) => method === "POST"));
  await restoreCloudBackup("demo", { ...backup, ledger: [] }, "overwrite");
  assert.ok(calls.some(({ method, table }) => method === "DELETE" && table === "family_ledger"));
});

test("overwriting restores skipped repeat dates; merging cannot hide local tasks", async (t) => {
  const calls = mockCloud(t);
  const withSkips = { ...backup, deletedTaskIds: ["repeat:a:2026-03-02"] };
  assert.throws(() => validateBackup({ ...backup, deletedTaskIds: [task.id] }), /删除记录/);
  assert.throws(() => validateBackup({ ...backup, deletedTaskIds: [""] }), /删除记录/);
  await restoreCloudBackup("demo", withSkips, "merge");
  assert.ok(!calls.some((call) => call.table === "family_task_deletions"));
  await restoreCloudBackup("demo", withSkips, "overwrite");
  const restored = calls.find((call) => call.table === "family_task_deletions" && call.method === "POST");
  assert.equal(restored.rows[0].task_id, withSkips.deletedTaskIds[0]);
});
