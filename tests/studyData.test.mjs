import assert from "node:assert/strict";
import test from "node:test";
import { parseBackup, validateBackup } from "../src/backup.ts";
import { decodeStudyData, encodeStudyData, isTotalSession } from "../src/studyData.ts";
import {
  addCloudTasks, fetchCloudData, getBadgeStats, restoreCloudBackup, updateCloudTask, updateCloudTaskIfUnchanged,
} from "../src/supabase.ts";

const start = "2026-02-28T09:00:00.000Z";
const end = "2026-02-28T09:12:00.000Z";
const segment = { start, end };
const homework = {
  id: "a", category: "数学", title: "口算", description: "第1页\n“心算” ✏️",
  status: "completed", repeatType: "none", startDate: "2026-02-28", actualMinutes: 12,
  autoComplete: true, rewardPoints: 2, penaltyPoints: 1, overduePoints: 0, createdAt: start,
};
const total = {
  ...homework, id: "session:example", category: "未分科", title: "总计时",
  autoComplete: false, rewardPoints: 0, penaltyPoints: 0, segments: [segment],
};
const linked = { ...homework, totalSessionId: total.id, actualMinutes: 4 };
const backup = { tasks: [linked, total], exams: [], badges: [], settings: [], rewards: [] };

test("legacy descriptions remain plain; new metadata round-trips without changing task fields", () => {
  assert.equal(encodeStudyData(homework), homework.description);
  for (const description of ["", '{"estimated":true}', "@homework/study:v1:bad", "@homework/study:v1:{\"estimated\":1}",
    "@homework/study:v1:{\"estimated\":true,\"id\":\"other\"}"]) {
    assert.deepEqual(decodeStudyData(description), { description });
  }
  for (const data of [
    { estimated: false }, { segments: [] }, { totalSessionId: total.id },
    { description: homework.description, estimated: true, segments: [{ ...segment, estimated: true }, { start: end, end: "2026-02-28T09:20:00Z" }] },
  ]) {
    assert.deepEqual(decodeStudyData(encodeStudyData(data)), data);
  }
});

test("sessions count minutes only; linked homework still counts its own minutes and completion", () => {
  assert.equal(isTotalSession(total), true);
  assert.equal(isTotalSession(linked), false);
  const stats = getBadgeStats([
    { ...total, id: "session:earlier", startDate: "2026-02-27" },
    { ...total, status: "paused" }, linked,
    { ...total, id: "session:later", startDate: "2026-03-01", actualMinutes: 10 },
  ], [], [], "2026-02-28");
  assert.equal(stats.studyMinutes, 26);
  assert.equal(stats.completedTasks, 1);
  assert.equal(stats.completedDays, 1);
  assert.equal(stats.perfectDays, 1);
  assert.equal(stats.consecutiveDays, 1);
  assert.equal(getBadgeStats([total]).completedTasks, 0);
});

test("backups preserve study fields and reject invalid metadata before restore", () => {
  assert.deepEqual(parseBackup(JSON.stringify(backup)), backup);
  for (const change of [
    { estimated: "false" }, { totalSessionId: "a" }, { totalSessionId: "session:" }, { segments: {} },
    { segments: [null] }, { segments: [{ start, end: start }] }, { segments: [{ start: end, end: start }] },
    { segments: [{ start: "2026-02-29T09:00:00Z", end }] }, { segments: [{ ...segment, estimated: 0 }] },
    { ...total, rewardPoints: 1 }, { ...total, category: "语文" },
  ]) {
    assert.throws(() => validateBackup({ ...backup, tasks: [{ ...homework, ...change }] }), /第 1 条/);
  }
});

function mockCloud(t) {
  const rows = new Map();
  const patches = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    const query = url.searchParams;
    if (!url.pathname.endsWith("/family_tasks")) return Response.json([]);
    const row = rows.get(query.get("id")?.slice(3));
    if (init.method === "GET" && row) return Response.json(row);
    if (init.method === "GET") {
      return Response.json([...rows.values()], { headers: { "content-range": "0-" + (rows.size - 1) + "/" + rows.size } });
    }
    const body = JSON.parse(init.body);
    if (init.method === "POST") {
      for (const item of body) rows.set(item.id, item);
      return new Response(null, { status: 204 });
    }
    patches.push({ query, body });
    const expected = row.description == null ? "is.null" : "eq." + row.description;
    if (query.has("description") && query.get("description") !== expected) return Response.json([]);
    Object.assign(row, body);
    return Response.json([{ id: row.id }]);
  });
  return { rows, patches };
}

test("restore and fetch round-trip study data in one existing column and preserve all task rows", async (t) => {
  const { rows } = mockCloud(t);
  await restoreCloudBackup("demo", backup, "merge");
  for (const row of rows.values()) {
    assert.equal("segments" in row || "estimated" in row || "totalSessionId" in row, false);
  }
  const { tasks } = await fetchCloudData("demo");
  assert.equal(tasks.length, 2);
  assert.equal(tasks[0].totalSessionId, total.id);
  assert.equal(tasks[0].description, linked.description);
  assert.equal(tasks[0].segments, undefined);
  assert.deepEqual(tasks[1].segments, [segment]);
});

test("conditional edits preserve prior metadata and reject stale descriptions or stale segments", async (t) => {
  const { rows, patches } = mockCloud(t);
  await addCloudTasks("demo", [total]);
  const original = rows.get(total.id).description;
  assert.equal(await updateCloudTaskIfUnchanged("demo", total, { description: "新说明" }), true);
  assert.equal(patches[0].query.get("description"), "eq." + original);
  assert.deepEqual(decodeStudyData(patches[0].body.description), { description: "新说明", segments: [segment] });
  assert.equal(await updateCloudTaskIfUnchanged("demo", total, { segments: [] }), false);
  const updated = { ...total, description: "新说明" };
  assert.equal(await updateCloudTaskIfUnchanged("demo", updated, { title: "周末" }), true);
  assert.deepEqual(patches.at(-1).body, { title: "周末" });
  assert.equal(await updateCloudTaskIfUnchanged("demo", updated, { segments: [] }), true);
  assert.equal(await updateCloudTaskIfUnchanged("demo", updated, { description: "过时的修改" }), false);
  assert.deepEqual(decodeStudyData(rows.get(total.id).description), { description: "新说明", segments: [] });
});

test("older edit callers retain hidden data; null descriptions use an IS NULL predicate", async (t) => {
  const { rows, patches } = mockCloud(t);
  const task = { ...homework, description: undefined };
  await addCloudTasks("demo", [task]);
  assert.equal(await updateCloudTaskIfUnchanged("demo", task, { segments: [segment] }), true);
  assert.equal(patches[0].query.get("description"), "is.null");
  await updateCloudTask("demo", task.id, { description: "更新备注" });
  assert.deepEqual(decodeStudyData(rows.get(task.id).description), { description: "更新备注", segments: [segment] });
});

test("timer protection, pending intervals and historical corrections round-trip through cloud and backup",async t=>{
  mockCloud(t);
  const timer={...homework,status:"running",startTime:start,remindAt:end};
  await addCloudTasks("demo",[timer]);
  const loaded=(await fetchCloudData("demo")).tasks[0];
  assert.equal(loaded.remindAt,end);
  const change={status:"paused",startTime:null,segments:[{...segment,review:"pending"}]};
  assert.ok(await updateCloudTaskIfUnchanged("demo",loaded,change));
  const paused=(await fetchCloudData("demo")).tasks[0];
  assert.equal(paused.segments[0].review,"pending");
  assert.ok(await updateCloudTaskIfUnchanged("demo",paused,{segments:[{...segment,review:"confirmed"}]}));
  const fixed=(await fetchCloudData("demo")).tasks[0];
  assert.equal(parseBackup(JSON.stringify({...backup,tasks:[fixed]})).tasks[0].segments[0].review,"confirmed");
  assert.throws(()=>validateBackup({...backup,tasks:[{...timer,segments:[{...segment,review:"fake"}]}]}));
  assert.equal(await updateCloudTaskIfUnchanged("demo",paused,change),false);
});
