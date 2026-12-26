import assert from "node:assert/strict";
import test from "node:test";
import {
  addCloudLedger, addCloudTasks, ensureCloudSeedData, fetchCloudData,
  fetchCloudTaskDeletionIds, refreshCloudBadges, updateCloudTaskIfUnchanged, restoreCloudBackup, upsertCloudReward,
} from "../src/supabase.ts";

// Exercise the actual query builder while keeping every request in memory.
function mockCloud(t, respond = () => new Response(null, { status: 204 })) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    const call = {
      table: url.pathname.split("/").at(-1),
      method: init.method,
      query: Object.fromEntries(url.searchParams),
      prefer: new Headers(init.headers).get("prefer"),
      body: init.body && JSON.parse(init.body),
    };
    calls.push(call);
    return respond(call);
  });
  return calls;
}

test("reads all rows with a smaller server limit and a stable tie-breaker per table", async (t) => {
  const records = {
    family_tasks: [{ id: "a" }, { id: "b" }],
    family_task_daily_plans: [
      { task_id: "a", plan_date: "2026-03-01", planned_minutes: 20 },
      { task_id: "b", plan_date: "2026-03-01", planned_minutes: 15 },
      { task_id: "a", plan_date: "2026-03-02", planned_minutes: 10 },
    ],
    family_task_deletions: [{ task_id: "x" }, { task_id: "y" }],
    family_ledger: [{ id: "p", points: 3 }, { id: "q", points: -1 }],
  };
  const calls = mockCloud(t, ({ table, query }) => {
    const rows = records[table] ?? [];
    const start = Number(query.offset);
    return Response.json(rows.slice(start, start + 1), {
      headers: { "content-range": rows.length ? `${start}-${start}/${rows.length}` : "*/0" },
    });
  });
  const data = await fetchCloudData("demo");
  const deleted = await fetchCloudTaskDeletionIds("demo");
  assert.deepEqual([...deleted], ["x", "y"]);
  assert.deepEqual(data.tasks.map((task) => task.dailyPlans), [
    { "2026-03-01": 20, "2026-03-02": 10 },
    { "2026-03-01": 15 },
  ]);
  assert.deepEqual(data.ledger.map((row) => row.points), [3, -1]);
  assert.equal(calls.length, 14);
  for (const { query, prefer, table } of calls) {
    assert.equal(query.family_code, "eq.demo");
    assert.match(prefer, /count=exact/);
    if (table === "family_task_daily_plans") assert.equal(query.order, "plan_date.asc,task_id.asc");
    else if (table === "family_task_deletions") assert.equal(query.order, "created_at.desc,task_id.asc");
    else assert.match(query.order, /(^|,)id\.asc$/);
  }
});

test("rejects incomplete or changing pages instead of returning a partial backup", async (t) => {
  let total = 2;
  mockCloud(t, ({ query }) => {
    if (query.offset === "0") return Response.json([{ task_id: "x" }], { headers: { "content-range": "0-0/2" } });
    return Response.json([], { headers: { "content-range": `*/${total}` } });
  });
  await assert.rejects(fetchCloudTaskDeletionIds("demo"), /不完整/);
  total = 3;
  await assert.rejects(fetchCloudTaskDeletionIds("demo"), /变化/);
});

test("handles missing count headers and detects repeated records across pages", async (t) => {
  const rows = [{ task_id: "a" }, { task_id: "b" }];
  mockCloud(t, ({ query }) => Response.json(rows.slice(Number(query.offset), Number(query.offset) + 1)));
  assert.deepEqual([...await fetchCloudTaskDeletionIds("demo")], ["a", "b"]);
  rows.push({ task_id: "a" });
  await assert.rejects(fetchCloudTaskDeletionIds("demo"), /变化/);
});

test("uses the loaded snapshot to seed only missing tables and skips conflicts", async (t) => {
  const calls = mockCloud(t);
  const data = { badges: [{}], rewards: [{}], settings: [{}], subjects: [{}] };
  assert.equal(await ensureCloudSeedData("demo", data), false);
  assert.equal(calls.length, 0);
  assert.equal(await ensureCloudSeedData("demo", { ...data, settings: [], subjects: [] }), true);
  assert.deepEqual(calls.map((call) => call.table).sort(), ["family_settings", "family_subjects"]);
  for (const call of calls) {
    assert.equal(call.method, "POST");
    assert.ok(call.body.every((row) => row.family_code === "demo"));
    assert.match(call.prefer, /resolution=ignore-duplicates/);
  }
  const today = new Date();
  const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  assert.equal(calls.find((call) => call.table === "family_settings").body[0].badge_start_date, localDate);
});

const task = {
  id: "a", status: "paused", actualMinutes: 0, startDate: "2026-03-01",
  repeatType: "daily", autoComplete: true, rewardPoints: 2, penaltyPoints: 1, overduePoints: 0,
};

test("repeated generation and stable ledger entries do not overwrite an existing row", async (t) => {
  const calls = mockCloud(t);
  await addCloudTasks("demo", [task], true);
  await addCloudLedger("demo", "earn", 2, "完成作业", "done:demo:a");
  assert.equal(calls[0].body[0].id, "a");
  assert.equal(calls[1].body[0].id, "done:demo:a");
  for (const call of calls) assert.match(call.prefer, /resolution=ignore-duplicates/);
});

test("task transitions compare the previous timer, status and points before updating", async (t) => {
  const calls = mockCloud(t, ({ query }) => Response.json(query.status === "eq.paused" ? [{ id: "a" }] : []));
  const startTime = "2026-03-01T00:01:00.000Z";
  assert.equal(await updateCloudTaskIfUnchanged("demo", task, { status: "running", startTime }), true);
  assert.equal(await updateCloudTaskIfUnchanged("demo", { ...task, status: "running", startTime }, { status: "completed" }), false);
  const [start, stale] = calls;
  assert.equal(start.method, "PATCH");
  assert.deepEqual(start.body, { status: "running", start_time: startTime });
  assert.equal(start.query.family_code, "eq.demo");
  assert.equal(start.query.id, "eq.a");
  assert.equal(start.query.actual_minutes, "eq.0");
  assert.equal(start.query.reward_points, "eq.2");
  assert.match(start.query.or, /start_time.is.null/);
  assert.equal(stale.query.start_time, "eq." + startTime);
  assert.equal(stale.query.select, "id");
});

test("a badge writes its reward only once and reports whether a refresh is needed", async (t) => {
  const calls = mockCloud(t, ({ method }) => method === "PATCH"
    ? Response.json([{ id: "first" }]) : new Response(null, { status: 204 }));
  const badge = { id: "first", conditionType: "completedTasks", conditionValue: 1, name: "第一颗星", icon: "Star", description: "", unlocked: false };
  const done = [{ ...task, status: "completed" }];
  assert.equal(await refreshCloudBadges("demo", [], [badge]), false);
  assert.equal(await refreshCloudBadges("demo", done, [{ ...badge, unlocked: true }]), false);
  assert.equal(calls.length, 0);
  assert.equal(await refreshCloudBadges("demo", done, [badge]), true);
  assert.deepEqual(calls.map(c => c.method), ["PATCH", "POST", "PATCH"]);
  assert.equal(calls[1].body[0].id, "badge-reward:demo:first");
  assert.equal(calls[1].body[0].points, 2);
  assert.match(calls[1].prefer, /resolution=ignore-duplicates/);
  for (const { query } of [calls[0], calls[2]]) {
    assert.equal(query.unlocked, "eq.false");
    assert.equal(query.unlocked_at, "is.null");
  }
  assert.equal(calls[2].query.description, "eq." + calls[0].body.description);
  assert.equal(calls[2].body.unlocked, true);
  assert.equal(calls[2].body.description, "");
});

test("reward categories and icon choices survive cloud reads and backup restores without touching points", async t => {
  let saved = [];
  const calls = mockCloud(t, ({ method, table, body, query }) => {
    if (method === "GET") return Response.json(table === "family_rewards" && query.offset === "0" ? saved : []);
    if (table === "family_rewards") saved = body;
    return new Response(null, { status: 204 });
  });
  const original = { id: "bike", title: "骑车", description: "周六一起出发", pointsCost: 35, icon: "Bike", category: "亲子时间", enabled: true };
  await upsertCloudReward("demo", original);
  assert.equal(saved[0].description, original.description);
  assert.equal(saved[0].family_code, "demo");
  assert.ok(!Object.hasOwn(saved[0], "category"));
  const snapshot = await fetchCloudData("demo");
  assert.deepEqual(snapshot.rewards, [original]);
  const legacy = { id: "zoo", title: "动物园", icon: "Ticket", pointsCost: 120, enabled: false };
  const unusual = { ...legacy, id: "x", icon: "@homework/reward:v1:old" };
  const backup = { ...snapshot, rewards: [original, legacy, unusual] };
  await restoreCloudBackup("other", JSON.parse(JSON.stringify(backup)), "merge");
  assert.equal(saved[1].icon, "Ticket");
  assert.equal(saved[1].family_code, "other");
  const restored = await fetchCloudData("other");
  assert.deepEqual(JSON.parse(JSON.stringify(restored.rewards)), backup.rewards);
  assert.equal(calls.filter(c => c.method !== "GET" && c.table !== "family_rewards").length, 0);
  for (const category of ["", "  ", "全部", "可兑换", 55, "字".repeat(13)]) {
    await assert.rejects(restoreCloudBackup("other", { ...backup, rewards: [{ ...original, category }] }, "merge"), /category/);
  }
});

test("a family can remove the final reward without reseeding it on refresh", async t => {
  const calls = mockCloud(t);
  const family = { badges: [{}], rewards: [], subjects: [{}], tasks: [], settings: [{ id: "default" }] };
  assert.equal(await ensureCloudSeedData("demo", family), false);
  assert.equal(calls.length, 0);
  await ensureCloudSeedData("new", { ...family, settings: [] });
  assert.equal(calls.filter(c => c.table === "family_rewards").length, 1);
});
